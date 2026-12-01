import path from 'path';
import { readJson, writeJson } from '../util/jsonFile';
import { humanBetween, jitter, pick, Range } from '../util/random';

/**
 * Spielprofil: Messwerte aus den eigenen Gates des Spielers.
 * Gibt es für eine Situation genug Messwerte, nimmt der Bot einen davon (leicht verrauscht).
 * Sonst nimmt er den Bereich aus der Config.
 *
 * Schlüssel: "<was>" mit optionaler Situation, z. B.
 *   "reaktion.zielwechsel@gamma.5"  → Gamma, Welle 5
 *   "reaktion.zielwechsel@gamma"    → Gamma, alle Wellen
 *   "reaktion.zielwechsel"          → überall
 */

const MIN_MESSWERTE = 20;
const MAX_MESSWERTE = 2000;

interface ProfilDaten {
    version: 1;
    werte: Record<string, number[]>;
    aufnahmen: number;
}

export interface Situation {
    gate?: string | null;
    welle?: number | null;
}

export class Profil {
    private daten: ProfilDaten;
    private readonly file: string;
    private aufnahmeAktiv = false;
    private ungespeichert = 0;

    constructor(dataDir: string) {
        this.file = path.join(dataDir, 'profil.json');
        this.daten = readJson<ProfilDaten>(this.file, { version: 1, werte: {}, aufnahmen: 0 });
    }

    get aufnahme(): boolean {
        return this.aufnahmeAktiv;
    }

    aufnahmeStarten(): void {
        this.aufnahmeAktiv = true;
        this.daten.aufnahmen++;
    }

    aufnahmeStoppen(): void {
        this.aufnahmeAktiv = false;
        this.speichern();
    }

    /** Messwert aufnehmen (nur im Aufnahmemodus). Wird für alle drei Ebenen gespeichert. */
    messen(was: string, wert: number, s: Situation = {}): void {
        if (!this.aufnahmeAktiv || !Number.isFinite(wert)) return;
        for (const key of schluessel(was, s)) {
            const liste = (this.daten.werte[key] ??= []);
            liste.push(Math.round(wert * 100) / 100);
            if (liste.length > MAX_MESSWERTE) liste.splice(0, liste.length - MAX_MESSWERTE);
        }
        if (++this.ungespeichert >= 50) this.speichern();
    }

    /** Wert für eine Situation: aus dem Profil, sonst aus dem Bereich */
    wert(was: string, fallback: Range, s: Situation = {}): number {
        for (const key of schluessel(was, s)) {
            const liste = this.daten.werte[key];
            if (liste && liste.length >= MIN_MESSWERTE) {
                const basis = pick(liste);
                return jitter(basis, Math.max(1, basis * 0.08));
            }
        }
        return humanBetween(fallback);
    }

    /** Übersicht für /profil vergleich */
    uebersicht(): { was: string; anzahl: number; median: number; p10: number; p90: number }[] {
        return Object.entries(this.daten.werte)
            .filter(([key]) => !key.includes('@'))
            .map(([was, liste]) => {
                const s = [...liste].sort((a, b) => a - b);
                const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
                return { was, anzahl: s.length, median: q(0.5), p10: q(0.1), p90: q(0.9) };
            })
            .sort((a, b) => a.was.localeCompare(b.was));
    }

    get anzahlAufnahmen(): number {
        return this.daten.aufnahmen;
    }

    speichern(): void {
        writeJson(this.file, this.daten);
        this.ungespeichert = 0;
    }
}

function schluessel(was: string, s: Situation): string[] {
    const keys: string[] = [];
    if (s.gate && s.welle != null) keys.push(`${was}@${s.gate}.${s.welle}`);
    if (s.gate) keys.push(`${was}@${s.gate}`);
    keys.push(was);
    return keys;
}
