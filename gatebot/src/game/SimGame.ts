import { EventEmitter } from 'events';
import type { BoosterKauf, GameClient, GameClientEvents, GateBauErgebnis } from './GameClient';
import { abstand, ChatKanal, GateTyp, Npc, PetGear, prozent, SpielZustand } from './types';
import type { Clock } from '../util/clock';
import { between, pick, random } from '../util/random';

/**
 * Simuliertes Galaxy Gate.
 * Kein echtes Spiel – dient zum Testen der Logik und des Discord-Teils, bevor der echte Client fertig ist.
 * Werte sind grob geschätzt, nicht die echten Werte von Krypton.
 */

interface AlienWerte {
    anzahl: number;
    hp: number;
    schild: number;
    schaden: number; // pro Sekunde
    reichweite: number;
    tempo: number;
    uridium: number;
}

const ALIENS: Record<string, AlienWerte> = {
    Streuner: { anzahl: 40, hp: 800, schild: 400, schaden: 10, reichweite: 350, tempo: 280, uridium: 2 },
    Lordakia: { anzahl: 40, hp: 2000, schild: 2000, schaden: 20, reichweite: 350, tempo: 320, uridium: 4 },
    Mordon: { anzahl: 40, hp: 60000, schild: 40000, schaden: 60, reichweite: 400, tempo: 150, uridium: 8 },
    Saimon: { anzahl: 80, hp: 3000, schild: 1500, schaden: 15, reichweite: 350, tempo: 300, uridium: 3 },
    Devolarium: { anzahl: 20, hp: 100000, schild: 100000, schaden: 250, reichweite: 500, tempo: 200, uridium: 40 },
    Kristallin: { anzahl: 80, hp: 50000, schild: 40000, schaden: 60, reichweite: 380, tempo: 330, uridium: 20 },
    Sibelon: { anzahl: 16, hp: 200000, schild: 200000, schaden: 500, reichweite: 550, tempo: 120, uridium: 80 },
    Sibelonit: { anzahl: 80, hp: 40000, schild: 40000, schaden: 60, reichweite: 380, tempo: 340, uridium: 20 },
    Kristallon: { anzahl: 16, hp: 400000, schild: 300000, schaden: 600, reichweite: 550, tempo: 140, uridium: 120 },
    Protegit: { anzahl: 30, hp: 50000, schild: 40000, schaden: 120, reichweite: 450, tempo: 330, uridium: 30 },
};
const REIHENFOLGE = Object.keys(ALIENS);
const FAKTOR: Record<GateTyp, number> = { alpha: 1, beta: 2, gamma: 3 };

const SCHIFF_HP = 300000;
const SCHIFF_SCHILD = 250000;
const SCHIFF_TEMPO = 450;
const LASER_SCHADEN = 40000; // pro Sekunde
const LASER_REICHWEITE = 650;
const KAMIKAZE_SCHADEN = 150000;
const KAMIKAZE_RADIUS = 500;
const KAMIKAZE_COOLDOWN = 30000;

export class SimGame implements GameClient {
    readonly name = 'Simulation';
    private emitter = new EventEmitter();
    private verbunden = false;
    private z: SpielZustand;
    private naechsteId = 1;
    private ziel: { x: number; y: number } | null = null;
    private kamikazeExplosionAm = 0;
    private aggro = new Set<number>();
    private naechsteWelleAm = 0;
    private gebaut: Record<GateTyp, boolean> = { alpha: true, beta: true, gamma: true };
    private letzterSchritt: number;
    private timer: NodeJS.Timeout | null = null;
    /** Für Tests: so oft wurde jede Aktion aufgerufen */
    readonly aufrufe: Record<string, number> = {};

    constructor(
        private readonly clock: Clock,
        private readonly spielername = 'Pilot',
        private readonly echtzeit = false,
    ) {
        this.letzterSchritt = clock.now();
        this.z = {
            map: '1-1',
            mapGroesse: { breite: 10400, hoehe: 6400 },
            gate: null,
            welle: null,
            welleFertig: false,
            gateFertig: false,
            schiff: {
                x: 5000,
                y: 3200,
                hp: SCHIFF_HP,
                hpMax: SCHIFF_HP,
                schild: SCHIFF_SCHILD,
                schildMax: SCHIFF_SCHILD,
                letzterTrefferAm: 0,
                bewegtSich: false,
                greiftAn: false,
                zielId: null,
                munition: 'UCB-100',
                rakete: null,
            },
            leben: null,
            npcs: [],
            pet: { vorhanden: true, intakt: true, aktiv: false, gear: null, kamikazeBereitAb: 0, kamikazeLaeuft: false },
            konto: { uridium: 500000, credits: 10000000, ehre: 0, ep: 0, extraEnergie: 200 },
            tot: false,
        };
    }

    private zaehlen(was: string): void {
        this.aufrufe[was] = (this.aufrufe[was] ?? 0) + 1;
    }

    // ───────── Verbindung ─────────

    async verbinden(): Promise<void> {
        this.verbunden = true;
        this.letzterSchritt = this.clock.now();
        if (this.echtzeit && !this.timer) {
            this.timer = setInterval(() => this.schritt(), 100);
        }
    }

    async trennen(): Promise<void> {
        this.verbunden = false;
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    istVerbunden(): boolean {
        return this.verbunden;
    }

    zustand(): SpielZustand | null {
        return this.verbunden ? this.z : null;
    }

    on<E extends keyof GameClientEvents>(event: E, listener: GameClientEvents[E]): void {
        this.emitter.on(event, listener as (...a: unknown[]) => void);
    }

    off<E extends keyof GameClientEvents>(event: E, listener: GameClientEvents[E]): void {
        this.emitter.off(event, listener as (...a: unknown[]) => void);
    }

    /** Nur für Tests: Verbindung abbrechen lassen */
    simuliereTrennung(grund: 'getrennt' | 'anderswo_eingeloggt'): void {
        this.verbunden = false;
        this.emitter.emit('getrennt', grund);
    }

    /** Nur für Tests: Chatnachricht empfangen */
    simuliereChat(kanal: ChatKanal, von: string, text: string): void {
        this.emitter.emit('chat', { kanal, von, text, am: this.clock.now() });
    }

    // ───────── Aktionen ─────────

    async zielWaehlen(npcId: number): Promise<void> {
        this.zaehlen('zielWaehlen');
        if (this.z.npcs.some((n) => n.id === npcId)) this.z.schiff.zielId = npcId;
    }
    async angreifen(): Promise<void> {
        this.zaehlen('angreifen');
        if (this.z.schiff.zielId !== null) this.z.schiff.greiftAn = true;
    }
    async angriffStoppen(): Promise<void> {
        this.zaehlen('angriffStoppen');
        this.z.schiff.greiftAn = false;
    }
    async fliegenZu(x: number, y: number): Promise<void> {
        this.zaehlen('fliegenZu');
        this.ziel = { x, y };
        this.z.schiff.bewegtSich = true;
    }
    async munitionWaehlen(typ: string): Promise<void> {
        this.zaehlen(`munition:${typ}`);
        this.z.schiff.munition = typ;
    }
    async raketeWaehlen(typ: string): Promise<void> {
        this.zaehlen('raketeWaehlen');
        this.z.schiff.rakete = typ;
    }
    async raketeFeuern(): Promise<void> {
        this.zaehlen('raketeFeuern');
        const ziel = this.z.npcs.find((n) => n.id === this.z.schiff.zielId);
        if (ziel && abstand(ziel, this.z.schiff) < LASER_REICHWEITE) this.schaden(ziel, 6000, false);
    }
    async petStarten(): Promise<void> {
        this.zaehlen('petStarten');
        if (this.z.pet.intakt) this.z.pet.aktiv = true;
    }
    async petGearWaehlen(gear: PetGear): Promise<void> {
        this.zaehlen(`pet:${gear}`);
        const p = this.z.pet;
        if (!p.intakt || !p.aktiv) return;
        if (gear === 'kamikaze') {
            if (this.clock.now() < p.kamikazeBereitAb || p.kamikazeLaeuft) return;
            p.gear = 'kamikaze';
            p.kamikazeLaeuft = true;
            this.kamikazeExplosionAm = this.clock.now() + between([3000, 5000]);
        } else {
            p.gear = gear;
        }
    }
    async petReparieren(): Promise<void> {
        this.zaehlen('petReparieren');
        this.z.pet.intakt = true;
        this.z.pet.aktiv = false;
        this.z.pet.gear = null;
    }
    async schiffReparieren(): Promise<void> {
        this.zaehlen('schiffReparieren');
        if (!this.z.tot) return;
        const s = this.z.schiff;
        this.z.tot = false;
        s.hp = s.hpMax;
        s.schild = s.schildMax;
        s.x = between([500, this.z.mapGroesse.breite - 500]);
        s.y = between([500, this.z.mapGroesse.hoehe - 500]);
        s.greiftAn = false;
        s.zielId = null;
        if (this.z.leben !== null) this.z.leben--;
    }
    async gateBetreten(gate: GateTyp): Promise<void> {
        this.zaehlen('gateBetreten');
        // In der Simulation bleiben Gates gebaut, damit man endlos testen kann
        if (!this.gebaut[gate]) throw new Error(`${gate}-Gate ist nicht gebaut`);
        Object.assign(this.z, { gate, map: `GG ${gate}`, welle: null, welleFertig: false, gateFertig: false, leben: 5 });
        this.z.schiff.x = 5200;
        this.z.schiff.y = 3200;
        this.z.npcs = [];
        this.naechsteWelleAm = this.clock.now() + 3000;
    }
    async gateBauen(gate: GateTyp, budget: number, extraEnergieZuerst: boolean): Promise<GateBauErgebnis> {
        this.zaehlen('gateBauen');
        if (this.gebaut[gate]) return { fertig: true, uridiumAusgegeben: 0, extraEnergieVerbraucht: 0 };
        let energie = 0;
        if (extraEnergieZuerst) {
            energie = Math.min(this.z.konto.extraEnergie, 40);
            this.z.konto.extraEnergie -= energie;
        }
        const kosten = Math.min(budget, Math.round(between([5000, 20000])));
        this.z.konto.uridium -= kosten;
        this.gebaut[gate] = true;
        return { fertig: true, uridiumAusgegeben: kosten, extraEnergieVerbraucht: energie };
    }
    async gateAufMapStellen(): Promise<void> {
        this.zaehlen('gateAufMapStellen');
    }
    async boosterKaufen(typ: BoosterKauf['typ']): Promise<BoosterKauf> {
        this.zaehlen(`booster:${typ}`);
        this.z.konto.uridium -= 2500;
        return { typ, kostenUridium: 2500 };
    }
    async boosterAktiv(): Promise<boolean> {
        return random() < 0.7;
    }
    async skylabPromeriumSenden(): Promise<number> {
        this.zaehlen('skylab');
        return Math.round(between([50, 300]));
    }
    async laserUpgraden(): Promise<boolean> {
        this.zaehlen('laserUpgrade');
        return true;
    }
    async chatSenden(kanal: ChatKanal, text: string, an?: string): Promise<void> {
        this.zaehlen('chatSenden');
        void kanal;
        void text;
        void an;
    }
    async screenshot(): Promise<Buffer | null> {
        return null;
    }

    // ───────── Simulation ─────────

    private schaden(npc: Npc, menge: number, sab: boolean): void {
        if (npc.schild > 0) {
            const aufSchild = Math.min(npc.schild, menge * (sab ? 1.5 : 0.7));
            npc.schild -= aufSchild;
            if (sab) this.z.schiff.schild = Math.min(this.z.schiff.schildMax, this.z.schiff.schild + aufSchild * 0.5);
            menge = sab ? 0 : menge * 0.3;
        }
        npc.hp -= menge;
    }

    private welleSpawnen(nummer: number): void {
        const name = REIHENFOLGE[nummer - 1];
        const w = ALIENS[name];
        const f = FAKTOR[this.z.gate!];
        const npcs: Npc[] = [];
        for (let i = 0; i < w.anzahl; i++) {
            const winkel = random() * Math.PI * 2;
            const r = between([1500, 2500]);
            npcs.push({
                id: this.naechsteId++,
                name: `-=[ ${name} ]=-`,
                x: Math.min(10000, Math.max(200, this.z.schiff.x + Math.cos(winkel) * r)),
                y: Math.min(6200, Math.max(200, this.z.schiff.y + Math.sin(winkel) * r)),
                hp: w.hp * f,
                hpMax: w.hp * f,
                schild: w.schild * f,
                schildMax: w.schild * f,
            });
        }
        this.z.npcs = npcs;
        this.aggro = new Set(npcs.map((n) => n.id));
        this.z.welle = nummer;
        this.z.welleFertig = false;
    }

    /** Einen Simulationsschritt ausführen (wird im Test von Hand, im Echtzeitmodus per Timer aufgerufen) */
    schritt(): void {
        const now = this.clock.now();
        const dt = Math.min(500, now - this.letzterSchritt) / 1000;
        this.letzterSchritt = now;
        if (!this.verbunden || dt <= 0) return;
        const z = this.z;
        const s = z.schiff;

        // Chat ab und zu
        if (this.echtzeit && random() < dt / 240) {
            this.emitter.emit('chat', {
                kanal: pick<ChatKanal>(['global', 'clan', 'privat']),
                von: pick(['Nova', 'Orion77', 'xXSlayerXx']),
                text: pick([`hey ${this.spielername}, kommst du mit ins Gate?`, `${this.spielername} bist du da?`, 'wer hat Lust auf Kappa?']),
                am: now,
            });
        }

        if (!z.gate) return;

        // Nach dem letzten Gate zurück auf die Heimat-Map, wie im Spiel
        if (z.gateFertig) {
            if (now - this.naechsteWelleAm > 5000) {
                Object.assign(z, { gate: null, map: '1-1', welle: null, gateFertig: false, welleFertig: false, leben: null });
            }
            return;
        }

        // Wellen
        if (z.npcs.length === 0 && !z.gateFertig) {
            if (z.welle !== null && !z.welleFertig) {
                z.welleFertig = true;
                this.naechsteWelleAm = now + 4000;
                if (z.welle >= REIHENFOLGE.length) {
                    z.gateFertig = true;
                    z.konto.ep += 1000000 * FAKTOR[z.gate];
                    z.konto.ehre += 10000 * FAKTOR[z.gate];
                    z.konto.uridium += 30000 * FAKTOR[z.gate];
                }
            }
            if (now >= this.naechsteWelleAm && !z.gateFertig) this.welleSpawnen((z.welle ?? 0) + 1);
        }

        if (z.tot) return;

        // Schiff bewegen
        if (this.ziel) {
            const d = abstand(s, this.ziel);
            const schritt = SCHIFF_TEMPO * dt;
            if (d <= schritt) {
                s.x = this.ziel.x;
                s.y = this.ziel.y;
                this.ziel = null;
                s.bewegtSich = false;
            } else {
                s.x += ((this.ziel.x - s.x) / d) * schritt;
                s.y += ((this.ziel.y - s.y) / d) * schritt;
            }
        }

        // Schiff schießt
        const ziel = z.npcs.find((n) => n.id === s.zielId);
        if (!ziel) {
            s.zielId = null;
            s.greiftAn = false;
        } else if (s.greiftAn && abstand(s, ziel) <= LASER_REICHWEITE) {
            this.schaden(ziel, LASER_SCHADEN * dt, (s.munition ?? '').startsWith('SAB'));
        }

        // PET
        const p = z.pet;
        if (p.kamikazeLaeuft && now >= this.kamikazeExplosionAm) {
            for (const n of z.npcs) {
                if (abstand(n, s) > KAMIKAZE_RADIUS) continue;
                const aufSchild = Math.min(n.schild, KAMIKAZE_SCHADEN);
                n.schild -= aufSchild;
                n.hp -= KAMIKAZE_SCHADEN - aufSchild;
            }
            p.kamikazeLaeuft = false;
            p.intakt = false;
            p.aktiv = false;
            p.gear = null;
            p.kamikazeBereitAb = now + KAMIKAZE_COOLDOWN;
        } else if (p.aktiv && p.gear === 'passiv' && ziel) {
            ziel.hp -= 3000 * dt;
        }

        // NPCs bewegen und schießen
        for (const n of z.npcs) {
            const w = ALIENS[n.name.replace(/[^A-Za-z]/g, '')];
            const d = abstand(n, s);
            // Aggro: verlieren ab 3000 Abstand, wieder ab 1100 oder wenn beschossen
            if (d > 3000) this.aggro.delete(n.id);
            else if (d < 1100 || (s.zielId === n.id && s.greiftAn)) this.aggro.add(n.id);
            if (!this.aggro.has(n.id)) continue;
            if (d > w.reichweite * 0.8) {
                const schritt = w.tempo * dt;
                n.x += ((s.x - n.x) / d) * schritt;
                n.y += ((s.y - n.y) / d) * schritt;
            }
            if (d <= w.reichweite) {
                let schaden = w.schaden * FAKTOR[z.gate] * dt;
                const aufSchild = Math.min(s.schild, schaden * 0.8);
                s.schild -= aufSchild;
                schaden -= aufSchild;
                s.hp -= schaden;
                s.letzterTrefferAm = now;
            }
        }

        // Tote NPCs entfernen
        const vorher = z.npcs.length;
        z.npcs = z.npcs.filter((n) => n.hp > 0);
        const kills = vorher - z.npcs.length;
        if (kills > 0) {
            const w = ALIENS[REIHENFOLGE[(z.welle ?? 1) - 1]];
            z.konto.uridium += kills * w.uridium * FAKTOR[z.gate];
            z.konto.ep += kills * 500;
            z.konto.ehre += kills * 5;
        }

        // Reparatur: steht, greift nicht an, seit 3 s nicht getroffen
        if (!s.bewegtSich && !s.greiftAn && now - s.letzterTrefferAm > 3000) {
            s.hp = Math.min(s.hpMax, s.hp + s.hpMax * 0.05 * dt);
            s.schild = Math.min(s.schildMax, s.schild + s.schildMax * 0.08 * dt);
        }

        if (s.hp <= 0) {
            s.hp = 0;
            z.tot = true;
            s.greiftAn = false;
            this.ziel = null;
            s.bewegtSich = false;
        }
    }

    /** Nur für Tests */
    get intern(): SpielZustand {
        return this.z;
    }

    hpProzent(): number {
        return prozent(this.z.schiff.hp, this.z.schiff.hpMax);
    }
}
