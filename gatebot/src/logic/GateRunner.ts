import type { ConfigStore } from '../config/ConfigStore';
import type { GameClient } from '../game/GameClient';
import { abstand, GateTyp, Npc, prozent, SpielZustand } from '../game/types';
import type { Profil, Situation } from '../profile/Profil';
import { ActionQueue } from '../core/ActionQueue';
import type { Clock } from '../util/clock';
import type { Logger } from '../util/log';
import { between, random } from '../util/random';
import { durchflugPunkt, fluchtPunkt, kreisPunkt, mittelpunkt, naechsterAbstand } from './geometrie';
import { MunitionsWahl } from './munition';
import { welleBestimmen, WellenInfo } from './wellen';
import { zielWaehlen } from './zielwahl';

/**
 * Spielt ein Galaxy Gate. Wird in jedem Tick mit dem aktuellen Spielzustand aufgerufen,
 * entscheidet, was zu tun ist, und plant die Aktionen mit menschlicher Verzögerung ein.
 *
 * Phasen pro Welle hängen von der Taktik ab (siehe wellen.ts):
 *  - kampf:              Ziel aus den N nächsten, kreisen, Munition wechseln, reparieren
 *  - kamikaze_stehen:    stehen, Ziel beschießen, Kamikaze wenn alle in Reichweite
 *  - kamikaze_durchflug: Abstand halten, Ziel anvisiert, bei bereitem Gear + Verzögerung durchfliegen
 */

type KamikazePhase = 'bereit_machen' | 'warten_reichweite' | 'verzoegerung' | 'anflug' | 'laeuft' | 'cooldown';

export interface RunnerHooks {
    /** Ein unbekannter NPC ist aufgetaucht – der Bot soll stoppen */
    unbekannt(namen: string[]): void;
    /** Neue Welle erkannt */
    neueWelle?(info: WellenInfo): void;
}

export interface RunnerStatus {
    gate: GateTyp;
    welle: WellenInfo | null;
    modus: string;
    kamikazePhase: KamikazePhase;
    kamikazeAusgeloest: number;
    reparieren: boolean;
    zielName: string | null;
}

export class GateRunner {
    private readonly queue = new ActionQueue();
    private readonly munition = new MunitionsWahl();

    private welle: WellenInfo | null = null;
    private zielId: number | null = null;
    private kreisRichtung: 1 | -1 = random() < 0.5 ? 1 : -1;
    private naechsterKreis = 0;
    private naechsteRakete = 0;
    private naechsterFlug = 0;

    private reparieren = false;
    private reparaturSchwelle: number;

    private kamikazePhase: KamikazePhase = 'bereit_machen';
    private kamikazeWarteSeit = 0;
    private kamikazeVerzoegerungBis = 0;
    private kamikazeAusgeloest = 0;
    private kamikazeLiefZuletzt = false;

    private wellenPauseBis = 0;
    /** Geschätzte Fluggeschwindigkeit des Schiffs (Einheiten pro Sekunde), aus der Beobachtung */
    private tempo = 400;
    private letztePosition: { x: number; y: number; t: number } | null = null;
    private letzteNpcAnzahl = 0;
    private extraAbstandBis = 0;

    /** Zeitpunkt des letzten Fortschritts (Kill oder Wellenwechsel), für die Hänger-Erkennung */
    letzterFortschritt: number;

    constructor(
        private readonly gate: GateTyp,
        private readonly client: GameClient,
        private readonly config: ConfigStore,
        private readonly profil: Profil,
        private readonly clock: Clock,
        private readonly log: Logger,
        private readonly hooks: RunnerHooks,
    ) {
        this.reparaturSchwelle = between(config.get().reparieren.startProzent);
        this.letzterFortschritt = clock.now();
    }

    /** Nach einer Chat-Erwähnung: eine Zeit lang mehr Abstand zu den NPCs */
    extraAbstand(): void {
        this.extraAbstandBis = this.clock.now() + this.config.get().chat.extraAbstandMs;
    }

    /** Wird die aktuelle Phase gerade durch Kamikaze bestimmt? Dann keine Unterbrechung. */
    kamikazeKritisch(): boolean {
        return this.kamikazePhase === 'anflug' || this.kamikazePhase === 'laeuft' || this.kamikazePhase === 'warten_reichweite';
    }

    status(): RunnerStatus {
        const z = this.client.zustand();
        const ziel = z?.npcs.find((n) => n.id === this.zielId);
        return {
            gate: this.gate,
            welle: this.welle,
            modus: this.welle?.taktik ?? 'warten',
            kamikazePhase: this.kamikazePhase,
            kamikazeAusgeloest: this.kamikazeAusgeloest,
            reparieren: this.reparieren,
            zielName: ziel?.name ?? null,
        };
    }

    /** Alle geplanten Aktionen verwerfen (bei Stopp, Tod, Reconnect) */
    zuruecksetzen(): void {
        this.queue.clear();
        this.zielId = null;
        this.reparieren = false;
        this.kamikazePhase = 'bereit_machen';
    }

    async tick(z: SpielZustand): Promise<void> {
        const now = this.clock.now();
        await this.queue.runDue(now, (label, err) => this.log.warn(`Aktion "${label}" fehlgeschlagen`, err));

        if (z.tot || z.gate !== this.gate) return;

        // Kamikaze-Zustand immer mitverfolgen, auch während einer Reparatur und beim Wellenwechsel
        this.kamikazeZustand(z, now);
        this.welleAktualisieren(z, now);
        this.fortschrittMessen(z, now);
        this.tempoMessen(z, now);

        // Pet immer einsatzbereit halten
        this.petPflegen(z);

        if (z.npcs.length === 0) {
            this.zielId = null;
            return;
        }

        // Pause zwischen den Wellen – nur, solange das Schiff nicht angegriffen wird
        if (now < this.wellenPauseBis && now - z.schiff.letzterTrefferAm > 1500) return;

        if (!this.welle) return;

        const situation: Situation = { gate: this.gate, welle: this.welle.nummer };

        if (this.reparaturNoetig(z)) {
            this.reparaturAblauf(z, now, situation);
            return;
        }

        switch (this.welle.taktik) {
            case 'kampf':
                this.kampf(z, now, situation);
                break;
            case 'kamikaze_stehen':
                this.kamikazeStehen(z, now, situation);
                break;
            case 'kamikaze_durchflug':
                this.kamikazeDurchflug(z, now, situation);
                break;
        }
    }

    // ───────────────────────── Welle ─────────────────────────

    private welleAktualisieren(z: SpielZustand, now: number): void {
        if (z.npcs.length === 0) return;
        const { info, unbekannt } = welleBestimmen(this.gate, z.welle, z.npcs);
        if (unbekannt.length > 0) {
            this.hooks.unbekannt(unbekannt);
            return;
        }
        if (!info) return;
        if (!this.welle || this.welle.nummer !== info.nummer || this.welle.alien !== info.alien) {
            const vorher = this.welle;
            this.welle = info;
            this.zielId = null;
            // Ein laufendes Kamikaze oder der Cooldown gehen in die neue Welle mit
            if (this.kamikazePhase !== 'laeuft' && this.kamikazePhase !== 'cooldown') this.kamikazePhase = 'bereit_machen';
            this.kamikazeAusgeloest = 0;
            this.kamikazeWarteSeit = 0;
            this.letzterFortschritt = now;
            if (vorher) {
                this.wellenPauseBis = now + this.profil.wert('pause.welle', this.config.get().pausen.zwischenWellenMs, { gate: this.gate });
            }
            this.log.info(`Welle ${info.nummer}: ${info.alien} (${info.taktik})`);
            this.hooks.neueWelle?.(info);
        }
    }

    private tempoMessen(z: SpielZustand, now: number): void {
        const p = this.letztePosition;
        if (p && z.schiff.bewegtSich && now - p.t >= 300) {
            const v = (abstand(p, z.schiff) / (now - p.t)) * 1000;
            if (v > 50 && v < 2000) this.tempo = this.tempo * 0.9 + v * 0.1;
        }
        if (!p || now - p.t >= 300) this.letztePosition = { x: z.schiff.x, y: z.schiff.y, t: now };
    }

    private fortschrittMessen(z: SpielZustand, now: number): void {
        if (z.npcs.length < this.letzteNpcAnzahl) this.letzterFortschritt = now;
        this.letzteNpcAnzahl = z.npcs.length;
    }

    // ───────────────────────── Helfer ─────────────────────────

    private klick(s: Situation, was = 'reaktion.klick'): number {
        return this.clock.now() + this.profil.wert(was, this.config.get().kampf.klickVerzoegerungMs, s);
    }

    private planen(label: string, at: number, run: () => Promise<void>): void {
        if (this.queue.has(label)) return;
        this.queue.schedule(at, label, run);
    }

    private ziel(z: SpielZustand): Npc | null {
        return z.npcs.find((n) => n.id === this.zielId && n.hp > 0) ?? null;
    }

    /** Sorgt dafür, dass ein gültiges Ziel ausgewählt ist. Gibt es zurück, sobald es im Spiel ausgewählt ist. */
    private zielSicherstellen(z: SpielZustand, s: Situation): Npc | null {
        const vorhanden = this.ziel(z);
        if (vorhanden) {
            if (z.schiff.zielId !== vorhanden.id) {
                this.planen('ziel', this.klick(s), () => this.client.zielWaehlen(vorhanden.id));
            }
            return z.schiff.zielId === vorhanden.id ? vorhanden : null;
        }
        if (this.queue.has('ziel')) return null;

        const neu = zielWaehlen(z.schiff, z.npcs, this.config.get().kampf.zielAuswahlAnzahl);
        if (!neu) return null;
        this.zielId = neu.id;
        this.munition.neuesZiel(neu, this.config.munition(this.gate, this.welle?.nummer ?? null));
        this.planen('ziel', this.klick(s, 'reaktion.zielwechsel'), () => this.client.zielWaehlen(neu.id));
        return null;
    }

    private munitionPruefen(z: SpielZustand, ziel: Npc, s: Situation): void {
        const regel = this.config.munition(this.gate, this.welle?.nummer ?? null);
        const soll = this.munition.gewuenscht(ziel, regel);
        if (soll.munition && z.schiff.munition !== soll.munition) {
            this.planen('munition', this.klick(s, 'reaktion.munition'), () => this.client.munitionWaehlen(soll.munition));
        }
        if (soll.rakete && z.schiff.rakete !== soll.rakete) {
            this.planen('rakete_wahl', this.klick(s), () => this.client.raketeWaehlen(soll.rakete));
        }
    }

    private raketePruefen(z: SpielZustand, now: number, s: Situation): void {
        const regel = this.config.munition(this.gate, this.welle?.nummer ?? null);
        const soll = this.munition.gewuenscht(this.ziel(z)!, regel);
        if (!soll.rakete || z.schiff.rakete !== soll.rakete || now < this.naechsteRakete) return;
        this.naechsteRakete = now + this.profil.wert('intervall.rakete', this.config.get().kampf.raketenIntervallMs, s);
        this.planen('rakete', this.klick(s), () => this.client.raketeFeuern());
    }

    private angriffSicherstellen(z: SpielZustand, ziel: Npc, s: Situation): void {
        if (!z.schiff.greiftAn && z.schiff.zielId === ziel.id) {
            this.planen('angriff', this.klick(s), () => this.client.angreifen());
        }
    }

    private angriffBeenden(z: SpielZustand, s: Situation): void {
        this.queue.cancel('angriff');
        if (z.schiff.greiftAn) this.planen('stopp', this.klick(s), () => this.client.angriffStoppen());
    }

    private fliegen(label: string, at: number, x: number, y: number): void {
        this.queue.cancel(label);
        this.queue.schedule(at, label, () => this.client.fliegenZu(Math.round(x), Math.round(y)));
    }

    private extraAbstandAktiv(): number {
        return this.clock.now() < this.extraAbstandBis ? this.config.get().chat.extraAbstand : 0;
    }

    private petPflegen(z: SpielZustand): void {
        const p = z.pet;
        if (!p.vorhanden) return;
        const s: Situation = { gate: this.gate, welle: this.welle?.nummer ?? null };
        if (!p.intakt) {
            this.planen('pet_reparieren', this.klick(s, 'reaktion.pet'), () => this.client.petReparieren());
            return;
        }
        if (!p.aktiv) {
            this.planen('pet_starten', this.klick(s, 'reaktion.pet'), () => this.client.petStarten());
        }
    }

    // ───────────────────────── Reparieren ─────────────────────────

    private reparaturNoetig(z: SpielZustand): boolean {
        const r = this.config.get().reparieren;
        const hp = prozent(z.schiff.hp, z.schiff.hpMax);
        const schild = z.schiff.schildMax > 0 ? prozent(z.schiff.schild, z.schiff.schildMax) : 100;

        if (this.reparieren) {
            if (hp >= r.fortsetzenProzent && schild >= r.fortsetzenProzent) {
                this.reparieren = false;
                this.reparaturSchwelle = between(r.startProzent);
                this.log.info('Reparatur fertig, weiter geht es');
            }
            return this.reparieren;
        }

        // In Kamikaze-Steh-Wellen wird nur im Notfall repariert, sonst würde die Taktik zerstört
        const schwelle = this.welle?.taktik === 'kamikaze_stehen' ? r.notfallProzent : this.reparaturSchwelle;
        // Während eines Kamikaze-Durchflugs nicht abbrechen
        if (this.welle?.taktik === 'kamikaze_durchflug' && this.kamikazeKritisch()) return false;

        if (hp < schwelle || schild < schwelle) {
            this.reparieren = true;
            this.log.info(`Reparatur bei HP ${hp.toFixed(0)} % / Schild ${schild.toFixed(0)} % (Grenze ${schwelle.toFixed(0)} %)`);
        }
        return this.reparieren;
    }

    private reparaturAblauf(z: SpielZustand, now: number, s: Situation): void {
        const r = this.config.get().reparieren;
        this.angriffBeenden(z, s);

        const sicher = naechsterAbstand(z.schiff, z.npcs) >= r.sicherheitsAbstand;
        const getroffen = now - z.schiff.letzterTrefferAm < r.ohneTrefferMs;

        // Weiterfliegen, solange nicht sicher oder noch getroffen wird
        if ((!sicher || getroffen) && now >= this.naechsterFlug) {
            const p = fluchtPunkt(z.schiff, z.npcs, r.sicherheitsAbstand + this.extraAbstandAktiv(), z.mapGroesse);
            this.naechsterFlug = now + between([1200, 2200]);
            this.fliegen('flug', this.klick(s, 'reaktion.flucht'), p.x, p.y);
        }
        // Wenn sicher: stehen bleiben (keine neuen Flüge), das Schiff repariert sich selbst
    }

    // ───────────────────────── Kampf ─────────────────────────

    private kampf(z: SpielZustand, now: number, s: Situation): void {
        const ziel = this.zielSicherstellen(z, s);
        if (!ziel) return;

        this.munitionPruefen(z, ziel, s);
        this.angriffSicherstellen(z, ziel, s);
        this.raketePruefen(z, now, s);

        // PET greift im Kampf passiv mit an
        if (z.pet.vorhanden && z.pet.intakt && z.pet.aktiv && z.pet.gear !== 'passiv') {
            this.planen('pet_gear', this.klick(s, 'reaktion.pet'), () => this.client.petGearWaehlen('passiv'));
        }

        // Um das Ziel kreisen
        if (now >= this.naechsterKreis) {
            const k = this.config.get().kampf;
            const radius = this.profil.wert('abstand.kampf', k.kreisRadius, s) + this.extraAbstandAktiv();
            this.naechsterKreis = now + this.profil.wert('intervall.kreis', k.kreisIntervallMs, s);
            if (random() < 0.05) this.kreisRichtung = this.kreisRichtung === 1 ? -1 : 1;
            const p = kreisPunkt(ziel, z.schiff, radius, this.kreisRichtung, z.mapGroesse);
            this.fliegen('flug', this.klick(s, 'reaktion.flug'), p.x, p.y);
        }
    }

    // ───────────────────────── Kamikaze ─────────────────────────

    /** Gemeinsamer Teil: erkennt Auslösen und Cooldown anhand des PET-Zustands */
    private kamikazeZustand(z: SpielZustand, now: number): void {
        const p = z.pet;
        if (p.kamikazeLaeuft) {
            this.kamikazePhase = 'laeuft';
        } else if (this.kamikazeLiefZuletzt) {
            // Gerade ausgelöst
            this.kamikazeAusgeloest++;
            this.letzterFortschritt = now;
            this.kamikazePhase = 'cooldown';
            this.log.info(`Kamikaze ${this.kamikazeAusgeloest}× ausgelöst`);
        }
        this.kamikazeLiefZuletzt = p.kamikazeLaeuft;

        if (this.kamikazePhase === 'cooldown' && p.intakt && p.aktiv && now >= p.kamikazeBereitAb) {
            this.kamikazePhase = 'bereit_machen';
        }
    }

    private petPassivWaehrendCooldown(z: SpielZustand, s: Situation, erlaubt: boolean): void {
        const p = z.pet;
        if (!erlaubt || !p.vorhanden || !p.intakt || !p.aktiv || p.kamikazeLaeuft) return;
        if (this.kamikazePhase === 'cooldown' && p.gear !== 'passiv') {
            this.planen('pet_gear', this.klick(s, 'reaktion.pet'), () => this.client.petGearWaehlen('passiv'));
        }
    }

    private kamikazeAktivieren(z: SpielZustand, s: Situation): void {
        if (z.pet.gear === 'kamikaze' && z.pet.kamikazeLaeuft) return;
        this.planen('pet_gear', this.klick(s, 'reaktion.kamikaze'), () => this.client.petGearWaehlen('kamikaze'));
    }

    private petKamikazeFaehig(z: SpielZustand, now: number): boolean {
        const p = z.pet;
        return p.vorhanden && p.intakt && p.aktiv && !p.kamikazeLaeuft && now >= p.kamikazeBereitAb;
    }

    private kamikazeStehen(z: SpielZustand, now: number, s: Situation): void {
        this.queue.cancel('flug'); // stehen bleiben

        const ziel = this.zielSicherstellen(z, s);
        if (ziel) {
            this.munitionPruefen(z, ziel, s);
            this.angriffSicherstellen(z, ziel, s);
        }

        this.petPassivWaehrendCooldown(z, s, true);

        if ((this.kamikazePhase === 'bereit_machen' || this.kamikazePhase === 'warten_reichweite') && this.petKamikazeFaehig(z, now)) {
            const k = this.config.get().kamikaze;
            if (this.kamikazePhase === 'bereit_machen') {
                this.kamikazePhase = 'warten_reichweite';
                this.kamikazeWarteSeit = now;
            }
            const alleNah = z.npcs.every((n) => abstand(z.schiff, n) <= k.reichweite);
            const zuLange = now - this.kamikazeWarteSeit > k.maxWarteMs;
            if (alleNah || zuLange) {
                if (zuLange && !alleNah) this.log.info('Nicht alle NPCs in Reichweite, Kamikaze trotzdem');
                this.kamikazeAktivieren(z, s);
            }
        }
    }

    private kamikazeDurchflug(z: SpielZustand, now: number, s: Situation): void {
        const k = this.config.get().kamikaze;

        // Schiff schießt in diesen Wellen nie selbst – nur Kamikaze tötet
        this.angriffBeenden(z, s);
        this.zielSicherstellen(z, s);
        this.petPassivWaehrendCooldown(z, s, k.passivInDurchflugWellen);

        const gruppe = mittelpunkt(z.npcs)!;
        const flucht = k.fluchtAbstand + this.extraAbstandAktiv();

        if (this.kamikazePhase === 'bereit_machen' && this.petKamikazeFaehig(z, now)) {
            this.kamikazePhase = 'verzoegerung';
            this.kamikazeVerzoegerungBis = now + this.profil.wert('kamikaze.verzoegerung', k.durchflugVerzoegerungMs, s);
            this.log.info(`Kamikaze bereit, Durchflug in ${((this.kamikazeVerzoegerungBis - now) / 1000).toFixed(0)} s`);
        }

        if (this.kamikazePhase === 'verzoegerung' && now >= this.kamikazeVerzoegerungBis) {
            if (!this.petKamikazeFaehig(z, now)) {
                this.kamikazePhase = 'cooldown';
            } else {
                this.kamikazePhase = 'anflug';
                const ziel = durchflugPunkt(z.schiff, gruppe, k.fluchtAbstand, z.mapGroesse);
                this.fliegen('flug', this.klick(s, 'reaktion.flug'), ziel.x, ziel.y);
                this.naechsterFlug = now + 8000;
            }
        }

        if (this.kamikazePhase === 'anflug') {
            // So früh aktivieren, dass es mitten in der Gruppe auslöst:
            // Strecke bis zur Mitte ≈ Tempo × mittlere Auslösezeit
            const ausloese = (k.ausloeseZeitMs[0] + k.ausloeseZeitMs[1]) / 2000;
            const aktivierungsAbstand = Math.max(k.reichweite * 0.5, this.tempo * ausloese);
            if (abstand(z.schiff, gruppe) <= aktivierungsAbstand) this.kamikazeAktivieren(z, s);
            // Ziel erreicht ohne Aktivierung (z. B. Gruppe hat sich bewegt) → neuer Anflug
            if (!z.schiff.bewegtSich && now >= this.naechsterFlug) {
                const ziel = durchflugPunkt(z.schiff, gruppe, k.fluchtAbstand, z.mapGroesse);
                this.fliegen('flug', this.klick(s, 'reaktion.flug'), ziel.x, ziel.y);
                this.naechsterFlug = now + 8000;
            }
            return;
        }

        if (this.kamikazePhase === 'laeuft') return; // weiterfliegen lassen

        // Sonst Abstand halten
        if (naechsterAbstand(z.schiff, z.npcs) < flucht && now >= this.naechsterFlug) {
            const p = fluchtPunkt(z.schiff, z.npcs, flucht, z.mapGroesse);
            this.naechsterFlug = now + between([1000, 2000]);
            this.fliegen('flug', this.klick(s, 'reaktion.flucht'), p.x, p.y);
        }
    }
}
