import path from 'path';
import type { ConfigStore } from '../config/ConfigStore';
import { readJson, writeJson } from '../util/jsonFile';
import type { Clock } from '../util/clock';

export type AusgabeArt = 'gates' | 'booster' | 'leben';

interface LimitDaten {
    tag: string;
    ausgaben: Record<AusgabeArt, number>;
    tode: number[]; // Zeitstempel
}

function tagVon(ms: number): string {
    // Tag in Schweizer Zeit, damit das Limit um Mitternacht bei dir zurückgesetzt wird
    return new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Zurich' });
}

/**
 * Tageslimits für Uridium und Zähler für Tode.
 * Wird gespeichert, damit ein Neustart die Limits nicht zurücksetzt.
 */
export class Limits {
    private daten: LimitDaten;
    private readonly file: string;

    constructor(
        dataDir: string,
        private readonly config: ConfigStore,
        private readonly clock: Clock,
    ) {
        this.file = path.join(dataDir, 'limits.json');
        this.daten = readJson<LimitDaten>(this.file, this.leer());
    }

    private leer(): LimitDaten {
        return { tag: tagVon(this.clock.now()), ausgaben: { gates: 0, booster: 0, leben: 0 }, tode: [] };
    }

    private aktuell(): LimitDaten {
        if (this.daten.tag !== tagVon(this.clock.now())) {
            this.daten = { ...this.leer(), tode: this.daten.tode };
            this.speichern();
        }
        return this.daten;
    }

    /** Wie viel Uridium heute für diese Art noch ausgegeben werden darf */
    rest(art: AusgabeArt): number {
        const limit = this.config.get().limits.uridiumProTag[art];
        return Math.max(0, limit - this.aktuell().ausgaben[art]);
    }

    darf(art: AusgabeArt, betrag: number): boolean {
        return betrag <= this.rest(art);
    }

    buchen(art: AusgabeArt, betrag: number): void {
        if (betrag <= 0) return;
        this.aktuell().ausgaben[art] += betrag;
        this.speichern();
    }

    ausgabenHeute(): Record<AusgabeArt, number> {
        return { ...this.aktuell().ausgaben };
    }

    todEintragen(): void {
        const now = this.clock.now();
        this.daten.tode = this.daten.tode.filter((t) => now - t < 24 * 3600 * 1000);
        this.daten.tode.push(now);
        this.speichern();
    }

    todeLetzteStunde(): number {
        const now = this.clock.now();
        return this.daten.tode.filter((t) => now - t < 3600 * 1000).length;
    }

    private speichern(): void {
        writeJson(this.file, this.daten);
    }
}
