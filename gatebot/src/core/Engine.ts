import type { ConfigStore } from '../config/ConfigStore';
import type { GameClient } from '../game/GameClient';
import { ChatKanal, ChatNachricht, GateTyp, SpielZustand, VerbindungsGrund } from '../game/types';
import { GateRunner, RunnerStatus } from '../logic/GateRunner';
import type { Profil } from '../profile/Profil';
import type { Limits } from '../safety/Limits';
import type { Zeitplan } from '../schedule/Zeitplan';
import type { Statistik } from '../stats/Statistik';
import type { Clock } from '../util/clock';
import { logger } from '../util/log';
import { between, humanBetween } from '../util/random';
import type { Bus, BotStatus } from './Bus';

const log = logger('engine');

interface GateSitzung {
    gate: GateTyp;
    start: number;
    uridium: number;
    ehre: number;
    ep: number;
    tode: number;
    ausgegeben: number;
}

export interface EngineStatus {
    status: BotStatus;
    grund: string | null;
    client: string;
    gate: GateTyp | null;
    runner: RunnerStatus | null;
    zustand: SpielZustand | null;
    gatesSeitStart: number;
    trockenlauf: boolean;
}

/**
 * Steuert den ganzen Bot: Start/Stopp, Gate-Zyklus, Tod, Reconnect, Sicherheitsregeln, Chat.
 * Die eigentliche Kampflogik steckt im GateRunner.
 */
export class Engine {
    private status: BotStatus = 'gestoppt';
    private grund: string | null = null;
    private runner: GateRunner | null = null;
    private sitzung: GateSitzung | null = null;
    private timer: NodeJS.Timeout | null = null;
    private beschaeftigt = false;
    private gewuenschtesGate: GateTyp | null = null;
    private gatesSeitStart = 0;
    private pauseBis = 0;
    private todBearbeitet = false;
    private haengerWarnungen = 0;
    private reconnectVersuche = 0;
    private ohneZustandSeit: number | null = null;
    private spielername: string;
    private client: GameClient;
    private readonly mitEvents = new WeakSet<GameClient>();

    constructor(
        /** Liefert den Client passend zur Config (mit oder ohne Trockenlauf) */
        private readonly clientFabrik: () => GameClient,
        private readonly config: ConfigStore,
        private readonly profil: Profil,
        private readonly limits: Limits,
        private readonly zeitplan: Zeitplan,
        private readonly statistik: Statistik,
        private readonly bus: Bus,
        private readonly clock: Clock,
        spielername: string,
        private readonly tickMs: [number, number] = [150, 250],
    ) {
        this.spielername = spielername;
        this.client = clientFabrik();
        this.clientEvents(this.client);
    }

    /** Beim Start den passenden Client holen (Trockenlauf wird erst nach /bot stop umgeschaltet) */
    private clientAktualisieren(): void {
        const neu = this.clientFabrik();
        if (neu === this.client) return;
        this.client = neu;
        this.clientEvents(neu);
    }

    get aktuellerClient(): GameClient {
        return this.client;
    }

    private clientEvents(client: GameClient): void {
        // Beim Trockenlauf steckt der echte Client darin; Ereignisse nur einmal pro echtem Client anmelden
        client = (client as { basis?: GameClient }).basis ?? client;
        if (this.mitEvents.has(client)) return;
        this.mitEvents.add(client);
        client.on('chat', (m) => this.chatEmpfangen(m));
        client.on('getrennt', (g) => this.getrennt(g));
        client.on('unbekannt', (b) => void this.notstopp('Unbekannte Nachricht vom Spiel', `${b}\nMöglicherweise wurde das Spiel aktualisiert.`));
    }

    // ───────────────────────── Steuerung ─────────────────────────

    async starten(gate?: GateTyp): Promise<void> {
        if (this.status === 'laeuft' || this.status === 'verbindet' || this.status === 'wartet_zeitplan') return;
        if (this.status === 'pausiert') {
            await this.fortsetzen();
            return;
        }
        this.clientAktualisieren();
        // Runner neu bauen, damit er den aktuellen Client nutzt (z. B. nach Umschalten des Trockenlaufs)
        this.runner = null;
        this.gewuenschtesGate = gate ?? null;
        this.haengerWarnungen = 0;
        this.reconnectVersuche = 0;
        await this.verbinden();
        this.statistik.laufzeitStart();
        if (!this.timer) this.schleife();
    }

    async stoppen(grund = 'Gestoppt'): Promise<void> {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.runner?.zuruecksetzen();
        this.statistik.laufzeitStopp();
        try {
            if (this.client.istVerbunden()) await this.client.angriffStoppen();
        } catch {
            /* egal */
        }
        await this.client.trennen().catch(() => undefined);
        this.setStatus('gestoppt', grund);
    }

    pausieren(grund = 'Pausiert'): void {
        if (this.status !== 'laeuft' && this.status !== 'wartet_zeitplan') return;
        this.runner?.zuruecksetzen();
        void this.client.angriffStoppen().catch(() => undefined);
        this.statistik.laufzeitStopp();
        this.setStatus('pausiert', grund);
    }

    async fortsetzen(): Promise<void> {
        if (this.status !== 'pausiert') return;
        if (!this.client.istVerbunden()) await this.verbinden();
        this.statistik.laufzeitStart();
        this.setStatus('laeuft');
        if (!this.timer) this.schleife();
    }

    info(): EngineStatus {
        return {
            status: this.status,
            grund: this.grund,
            client: this.client.name,
            gate: this.runner ? this.runner.status().gate : null,
            runner: this.runner?.status() ?? null,
            zustand: this.client.zustand(),
            gatesSeitStart: this.gatesSeitStart,
            trockenlauf: this.config.get().allgemein.trockenlauf,
        };
    }

    async screenshot(): Promise<Buffer | null> {
        return this.client.istVerbunden() ? this.client.screenshot() : null;
    }

    /**
     * Antwort im Spielchat senden, mit Tippzeit wie ein Mensch.
     * Der Bot spielt weiter, hält aber mehr Abstand zu den NPCs.
     */
    async chatAntworten(kanal: ChatKanal, text: string, an?: string): Promise<void> {
        if (!this.client.istVerbunden()) throw new Error('Nicht mit dem Spiel verbunden');
        this.runner?.extraAbstand();
        const cps = humanBetween(this.config.get().chat.tippZeichenProSekunde);
        const tippzeit = (text.length / cps) * 1000 + between([800, 2500]);
        await new Promise((r) => setTimeout(r, tippzeit));
        await this.client.chatSenden(kanal, text, kanal === 'privat' ? an : undefined);
    }

    // ───────────────────────── Intern ─────────────────────────

    private setStatus(s: BotStatus, grund?: string): void {
        const geaendert = s !== this.status || (grund ?? null) !== this.grund;
        this.status = s;
        this.grund = grund ?? null;
        if (geaendert) {
            log.info(`Status: ${s}${grund ? ` (${grund})` : ''}`);
            this.bus.emit('status', s, grund);
        }
    }

    private async verbinden(): Promise<void> {
        this.setStatus('verbindet');
        try {
            await this.client.verbinden();
            this.ohneZustandSeit = null;
            this.setStatus('laeuft');
        } catch (err) {
            const text = err instanceof Error ? err.message : String(err);
            await this.notstopp('Verbindung fehlgeschlagen', text);
            throw err;
        }
    }

    private async notstopp(titel: string, text: string): Promise<void> {
        log.error(`${titel}: ${text}`);
        const screenshot = await this.screenshot().catch(() => null);
        await this.stoppen(titel);
        this.setStatus('fehler', titel);
        this.bus.emit('warnung', { titel, text, gestoppt: true, screenshot });
    }

    private warnen(titel: string, text: string): void {
        log.warn(`${titel}: ${text}`);
        this.bus.emit('warnung', { titel, text, gestoppt: false });
    }

    private schleife(): void {
        const [min, max] = this.tickMs;
        this.timer = setTimeout(async () => {
            try {
                await this.tick();
            } catch (err) {
                log.error('Fehler im Ablauf', err);
            }
            if (this.timer) this.schleife();
        }, between([min, max]));
    }

    private getrennt(grund: VerbindungsGrund): void {
        if (this.status === 'gestoppt' || this.status === 'fehler') return;
        this.runner?.zuruecksetzen();
        if (grund === 'anderswo_eingeloggt') {
            this.pausieren('Du bist selbst eingeloggt');
            this.warnen('Bot pausiert', 'Du bist selbst eingeloggt. Mit /bot start geht es weiter.');
            return;
        }
        log.warn(`Verbindung getrennt (${grund})`);
        void this.neuVerbinden(grund);
    }

    private async neuVerbinden(grund: string): Promise<void> {
        if (this.reconnectVersuche >= 5) {
            await this.notstopp('Reconnect fehlgeschlagen', `5 Versuche ohne Erfolg (${grund}).`);
            return;
        }
        this.reconnectVersuche++;
        const warten = Math.min(300000, 15000 * 2 ** (this.reconnectVersuche - 1)) + between([0, 10000]);
        this.setStatus('verbindet', `Reconnect ${this.reconnectVersuche}/5 in ${Math.round(warten / 1000)} s`);
        await new Promise((r) => setTimeout(r, warten));
        if (this.status !== 'verbindet') return;
        try {
            await this.client.trennen().catch(() => undefined);
            await this.client.verbinden();
            this.reconnectVersuche = 0;
            this.setStatus('laeuft');
            this.bus.emit('info', 'Wieder verbunden');
        } catch {
            void this.neuVerbinden(grund);
        }
    }

    private chatEmpfangen(m: ChatNachricht): void {
        const name = this.spielername.trim().toLowerCase();
        if (!name || m.von.toLowerCase() === name) return;
        const erwaehnt = m.kanal === 'privat' || m.text.toLowerCase().includes(name);
        if (!erwaehnt) return;
        // Mehr Abstand, außer mitten in einer Kamikaze-Phase
        if (this.runner && !this.runner.kamikazeKritisch()) this.runner.extraAbstand();
        this.bus.emit('erwaehnung', m);
    }

    private welchesGate(): GateTyp | null {
        const c = this.config.get();
        if (this.gewuenschtesGate) return this.gewuenschtesGate;
        if (c.allgemein.modus === 'zeitplan') return this.zeitplan.aktuellesGate()?.gate ?? null;
        return c.allgemein.gate;
    }

    private async tick(): Promise<void> {
        if (this.status !== 'laeuft' && this.status !== 'wartet_zeitplan') return;
        if (this.beschaeftigt) return;
        const now = this.clock.now();

        const z = this.client.zustand();
        if (!z) {
            this.ohneZustandSeit ??= now;
            if (now - this.ohneZustandSeit > 60000) {
                this.ohneZustandSeit = null;
                void this.neuVerbinden('Keine Spieldaten seit 60 s');
            }
            return;
        }
        this.ohneZustandSeit = null;

        // Tod
        if (z.tot) {
            await this.todBehandeln(z);
            return;
        }
        this.todBearbeitet = false;

        // Schon in einem Gate, aber ohne Runner (Neustart, Reconnect): dort weitermachen
        if (z.gate && (!this.runner || this.sitzung?.gate !== z.gate)) {
            this.gateUebernehmen(z);
        }

        // Im Gate
        if (z.gate && this.runner && z.gate === this.sitzung?.gate) {
            if (z.gateFertig) {
                this.gateAbschliessen(z, true);
                return;
            }
            await this.runner.tick(z);
            this.haengerPruefen(now);
            return;
        }

        // Nicht im Gate: Pause abwarten, dann nächstes Gate vorbereiten
        if (now < this.pauseBis) return;

        const gate = this.welchesGate();
        if (!gate) {
            this.setStatus('wartet_zeitplan', 'Kein Zeitfenster aktiv');
            return;
        }
        if (this.status === 'wartet_zeitplan') this.setStatus('laeuft');

        this.beschaeftigt = true;
        try {
            await this.gateVorbereiten(gate);
        } catch (err) {
            await this.notstopp('Gate konnte nicht gestartet werden', err instanceof Error ? err.message : String(err));
        } finally {
            this.beschaeftigt = false;
        }
    }

    private haengerPruefen(now: number): void {
        if (!this.runner) return;
        const grenze = this.config.get().limits.haengerMinuten * 60000;
        if (now - this.runner.letzterFortschritt < grenze) return;
        this.haengerWarnungen++;
        this.runner.letzterFortschritt = now;
        if (this.haengerWarnungen === 1) {
            this.warnen('Kein Fortschritt', `Seit ${this.config.get().limits.haengerMinuten} min kein Kill. Ich verbinde neu.`);
            this.runner.zuruecksetzen();
            void this.neuVerbinden('Hänger');
        } else {
            void this.notstopp('Kein Fortschritt', 'Auch nach dem Neuverbinden kein Fortschritt. Bitte nachsehen.');
        }
    }

    private async todBehandeln(z: SpielZustand): Promise<void> {
        if (this.todBearbeitet) return;
        this.todBearbeitet = true;
        this.runner?.zuruecksetzen();
        this.limits.todEintragen();
        if (this.sitzung) this.sitzung.tode++;
        const l = this.config.get().limits;
        log.warn(`Schiff zerstört (${this.sitzung?.tode ?? 0}. Tod in diesem Gate)`);

        if (this.sitzung && this.sitzung.tode > l.maxToedeProGate) {
            await this.notstopp('Zu viele Tode', `${this.sitzung.tode} Tode in diesem Gate (Limit ${l.maxToedeProGate}).`);
            return;
        }
        if (this.limits.todeLetzteStunde() > l.maxToedeProStunde) {
            await this.notstopp('Zu viele Tode', `${this.limits.todeLetzteStunde()} Tode in der letzten Stunde (Limit ${l.maxToedeProStunde}).`);
            return;
        }
        if (z.leben === 0) {
            await this.notstopp('Keine Leben mehr', 'Im Gate sind keine Leben mehr übrig. Leben kaufen ist aus Sicherheitsgründen nicht automatisch.');
            return;
        }

        this.bus.emit('info', `Schiff zerstört, repariere (${z.leben ?? '?'} Leben übrig)`);
        await new Promise((r) => setTimeout(r, between([3000, 8000])));
        await this.client.schiffReparieren();
        this.todBearbeitet = false;
    }

    private async gateVorbereiten(gate: GateTyp): Promise<void> {
        const c = this.config.get();
        const z = this.client.zustand();
        if (!z) return;

        // Booster
        if (c.booster.aktiv) {
            for (const typ of ['ep', 'ehre', 'schild', 'schaden'] as const) {
                if (!c.booster[typ]) continue;
                if (await this.client.boosterAktiv(typ)) continue;
                if (this.limits.rest('booster') <= 0) {
                    this.warnen('Booster-Limit erreicht', `Heute kein Uridium mehr für Booster (${typ}).`);
                    break;
                }
                const kauf = await this.client.boosterKaufen(typ);
                this.limits.buchen('booster', kauf.kostenUridium);
                this.statistik.ausgabeEintragen('booster', kauf.kostenUridium);
                log.info(`Booster ${typ} gekauft (${kauf.kostenUridium} Uri)`);
            }
        }

        // Skylab und Laser
        if (c.skylab.aktiv && this.gatesSeitStart > 0 && this.gatesSeitStart % Math.max(1, c.skylab.alleGates) === 0) {
            if (c.skylab.promeriumSenden) log.info(`Promerium gesendet: ${await this.client.skylabPromeriumSenden()}`);
            if (c.skylab.laserUpgrade) log.info(`Laser-Upgrade: ${(await this.client.laserUpgraden()) ? 'ja' : 'nein'}`);
        }

        // Gate freiklicken
        if (c.gatesBauen.aktiv) {
            const rest = this.limits.rest('gates');
            const budget = c.gatesBauen.modus === 'uridiumLimit' ? Math.min(rest, c.gatesBauen.uridiumProGate) : rest;
            const erg = await this.client.gateBauen(gate, budget, c.gatesBauen.extraEnergieZuerst);
            this.limits.buchen('gates', erg.uridiumAusgegeben);
            this.statistik.ausgabeEintragen('gates', erg.uridiumAusgegeben);
            if (!erg.fertig) {
                await this.notstopp('Gate nicht fertig', `${gate}-Gate ist nach ${erg.uridiumAusgegeben} Uridium noch nicht fertig (Limit erreicht).`);
                return;
            }
            await this.client.gateAufMapStellen(gate);
        }

        // Gate betreten
        await this.client.gateBetreten(gate);
        const nach = this.client.zustand() ?? z;
        this.sitzung = null;
        this.gateUebernehmen({ ...nach, gate });
        this.bus.emit('info', `${gate[0].toUpperCase()}${gate.slice(1)}-Gate betreten`);
    }

    /** Runner für das Gate anlegen, in dem das Schiff ist. Eine laufende Sitzung desselben Gates bleibt erhalten. */
    private gateUebernehmen(z: SpielZustand): void {
        const gate = z.gate!;
        if (!this.sitzung || this.sitzung.gate !== gate) {
            this.sitzung = {
                gate,
                start: this.clock.now(),
                uridium: z.konto.uridium,
                ehre: z.konto.ehre,
                ep: z.konto.ep,
                tode: 0,
                ausgegeben: 0,
            };
            if (z.welle && z.welle > 1) this.bus.emit('info', `Setze ${gate}-Gate bei Welle ${z.welle} fort`);
        }
        this.haengerWarnungen = 0;
        this.runner = new GateRunner(gate, this.client, this.config, this.profil, this.clock, logger(`gate:${gate}`), {
            unbekannt: (namen) => void this.notstopp('Unbekannter NPC', `Unbekannte NPCs: ${namen.join(', ')}`),
        });
    }

    private gateAbschliessen(z: SpielZustand, erfolgreich: boolean): void {
        const s = this.sitzung;
        if (!s) return;
        const abschluss = {
            gate: s.gate,
            erfolgreich,
            dauerMs: this.clock.now() - s.start,
            uridiumAusgegeben: s.ausgegeben,
            uridiumVerdient: Math.max(0, z.konto.uridium - s.uridium + s.ausgegeben),
            ehre: z.konto.ehre - s.ehre,
            ep: z.konto.ep - s.ep,
            tode: s.tode,
        };
        this.statistik.gateEintragen(abschluss);
        this.bus.emit('gateFertig', abschluss);
        this.gatesSeitStart++;
        this.sitzung = null;
        this.runner = null;
        this.pauseBis = this.clock.now() + this.profil.wert('pause.gate', this.config.get().pausen.nachGateMs, { gate: s.gate });
        log.info(`Gate fertig in ${Math.round(abschluss.dauerMs / 60000)} min, Pause ${Math.round((this.pauseBis - this.clock.now()) / 1000)} s`);
    }
}
