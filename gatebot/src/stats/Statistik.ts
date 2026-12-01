import path from 'path';
import type { GateAbschluss } from '../core/Bus';
import type { GateTyp } from '../game/types';
import { readJson, writeJson } from '../util/jsonFile';
import type { Clock } from '../util/clock';

interface Eintrag extends GateAbschluss {
    am: number;
}

interface Ausgabe {
    am: number;
    art: 'gates' | 'booster' | 'leben' | 'sonstig';
    uridium: number;
}

interface StatistikDaten {
    gates: Eintrag[];
    ausgaben: Ausgabe[];
    laufzeit: { start: number; ende: number }[];
}

export type Zeitraum = 'heute' | 'woche' | 'monat' | 'gesamt';

export interface Auswertung {
    zeitraum: Zeitraum;
    gates: Record<GateTyp, { gespielt: number; geschafft: number }>;
    uridiumVerdient: number;
    uridiumAusgegeben: number;
    ehre: number;
    ep: number;
    tode: number;
    laufzeitMs: number;
    durchschnittGateMs: number;
}

function startVon(zeitraum: Zeitraum, now: number): number {
    if (zeitraum === 'gesamt') return 0;
    const d = new Date(now);
    // Mitternacht Schweizer Zeit (vereinfachter Ansatz über den Offset)
    const offset = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Zurich' })).getTime() - d.getTime();
    const lokal = new Date(now + offset);
    lokal.setUTCHours(0, 0, 0, 0);
    if (zeitraum === 'woche') lokal.setUTCDate(lokal.getUTCDate() - ((lokal.getUTCDay() + 6) % 7));
    if (zeitraum === 'monat') lokal.setUTCDate(1);
    return lokal.getTime() - offset;
}

export class Statistik {
    private daten: StatistikDaten;
    private readonly file: string;
    private sitzungStart: number | null = null;

    constructor(
        dataDir: string,
        private readonly clock: Clock,
    ) {
        this.file = path.join(dataDir, 'statistik.json');
        this.daten = readJson<StatistikDaten>(this.file, { gates: [], ausgaben: [], laufzeit: [] });
    }

    gateEintragen(g: GateAbschluss): void {
        this.daten.gates.push({ ...g, am: this.clock.now() });
        this.speichern();
    }

    ausgabeEintragen(art: Ausgabe['art'], uridium: number): void {
        if (uridium <= 0) return;
        this.daten.ausgaben.push({ am: this.clock.now(), art, uridium });
        this.speichern();
    }

    laufzeitStart(): void {
        if (this.sitzungStart === null) this.sitzungStart = this.clock.now();
    }

    laufzeitStopp(): void {
        if (this.sitzungStart === null) return;
        this.daten.laufzeit.push({ start: this.sitzungStart, ende: this.clock.now() });
        this.sitzungStart = null;
        this.speichern();
    }

    auswerten(zeitraum: Zeitraum): Auswertung {
        const now = this.clock.now();
        const ab = startVon(zeitraum, now);
        const gates = this.daten.gates.filter((g) => g.am >= ab);
        const a: Auswertung = {
            zeitraum,
            gates: { alpha: { gespielt: 0, geschafft: 0 }, beta: { gespielt: 0, geschafft: 0 }, gamma: { gespielt: 0, geschafft: 0 } },
            uridiumVerdient: 0,
            uridiumAusgegeben: 0,
            ehre: 0,
            ep: 0,
            tode: 0,
            laufzeitMs: 0,
            durchschnittGateMs: 0,
        };
        let dauer = 0;
        for (const g of gates) {
            a.gates[g.gate].gespielt++;
            if (g.erfolgreich) {
                a.gates[g.gate].geschafft++;
                dauer += g.dauerMs;
            }
            a.uridiumVerdient += g.uridiumVerdient;
            a.ehre += g.ehre;
            a.ep += g.ep;
            a.tode += g.tode;
        }
        // Ausgaben im Gate (Leben) + Ausgaben außerhalb (Gates bauen, Booster)
        a.uridiumAusgegeben =
            gates.reduce((s, g) => s + g.uridiumAusgegeben, 0) +
            this.daten.ausgaben.filter((x) => x.am >= ab).reduce((s, x) => s + x.uridium, 0);

        const sitzungen = [...this.daten.laufzeit];
        if (this.sitzungStart !== null) sitzungen.push({ start: this.sitzungStart, ende: now });
        for (const s of sitzungen) {
            if (s.ende < ab) continue;
            a.laufzeitMs += s.ende - Math.max(s.start, ab);
        }
        const geschafft = gates.filter((g) => g.erfolgreich).length;
        a.durchschnittGateMs = geschafft > 0 ? dauer / geschafft : 0;
        return a;
    }

    /** Laufzeit heute in ms (für die Statusnachricht) */
    laufzeitHeute(): number {
        return this.auswerten('heute').laufzeitMs;
    }

    private speichern(): void {
        // Alte Einträge nach einem Jahr entfernen, damit die Datei klein bleibt
        const grenze = this.clock.now() - 366 * 24 * 3600 * 1000;
        this.daten.gates = this.daten.gates.filter((g) => g.am >= grenze);
        this.daten.ausgaben = this.daten.ausgaben.filter((g) => g.am >= grenze);
        this.daten.laufzeit = this.daten.laufzeit.filter((g) => g.ende >= grenze);
        writeJson(this.file, this.daten);
    }
}
