import path from 'path';
import { readJson, writeJson } from '../util/jsonFile';
import { Config, MunitionsRegel, standardConfig } from './schema';
import type { GateTyp } from '../game/types';

type Listener = (config: Config) => void;

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Ergänzt fehlende Felder aus den Standardwerten, damit alte Config-Dateien nach Updates weiter funktionieren. */
function merge<T>(base: T, override: unknown): T {
    if (!isObject(base) || !isObject(override)) {
        return (override === undefined ? base : override) as T;
    }
    const result: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(override)) {
        const baseValue = (base as Record<string, unknown>)[key];
        result[key] = isObject(baseValue) && isObject(value) ? merge(baseValue, value) : value;
    }
    return result as T;
}

export class ConfigStore {
    private config: Config;
    private listeners: Listener[] = [];
    private readonly file: string;

    constructor(dataDir: string) {
        this.file = path.join(dataDir, 'config.json');
        this.config = merge(standardConfig(), readJson<unknown>(this.file, {}));
        this.speichern();
    }

    get(): Config {
        return this.config;
    }

    onChange(listener: Listener): void {
        this.listeners.push(listener);
    }

    /** Wert über einen Pfad lesen, z. B. "reparieren.startProzent" */
    lesen(pfad: string): unknown {
        return pfad.split('.').reduce<unknown>((obj, key) => (isObject(obj) ? obj[key] : undefined), this.config);
    }

    /** Wert über einen Pfad setzen. Wirft bei ungültigem Pfad oder Wert. */
    setzen(pfad: string, wert: unknown): void {
        const keys = pfad.split('.');
        const letzter = keys.pop()!;
        const neu = structuredClone(this.config);
        let ziel: Record<string, unknown> = neu as unknown as Record<string, unknown>;
        for (const key of keys) {
            if (!isObject(ziel[key])) {
                if (ziel[key] === undefined) ziel[key] = {};
                else throw new Error(`Ungültiger Pfad: ${pfad}`);
            }
            ziel = ziel[key] as Record<string, unknown>;
        }
        ziel[letzter] = wert;
        pruefen(neu);
        this.config = neu;
        this.speichern();
        for (const l of this.listeners) l(this.config);
    }

    aktualisieren(fn: (c: Config) => void): void {
        const neu = structuredClone(this.config);
        fn(neu);
        pruefen(neu);
        this.config = neu;
        this.speichern();
        for (const l of this.listeners) l(this.config);
    }

    /** Munitionsregel für ein Gate und eine Welle, mit Standardwerten des Gates aufgefüllt */
    munition(gate: GateTyp, welle: number | null): MunitionsRegel {
        const g = this.config.munition[gate];
        const abweichung = welle !== null ? g.wellen[String(welle)] ?? {} : {};
        return { ...g.standard, ...abweichung };
    }

    private speichern(): void {
        writeJson(this.file, this.config);
    }
}

/** Prüft die Config auf offensichtliche Fehler. Wirft mit verständlicher Meldung. */
export function pruefen(c: Config): void {
    const bereich = (name: string, r: unknown, min = 0, max = Number.POSITIVE_INFINITY) => {
        if (!Array.isArray(r) || r.length !== 2 || r.some((v) => typeof v !== 'number' || Number.isNaN(v))) {
            throw new Error(`${name} muss aus zwei Zahlen bestehen`);
        }
        if (r[0] > r[1]) throw new Error(`${name}: der erste Wert muss kleiner oder gleich dem zweiten sein`);
        if (r[0] < min || r[1] > max) throw new Error(`${name} muss zwischen ${min} und ${max} liegen`);
    };
    const zahl = (name: string, v: unknown, min = 0, max = Number.POSITIVE_INFINITY) => {
        if (typeof v !== 'number' || Number.isNaN(v) || v < min || v > max) {
            throw new Error(`${name} muss eine Zahl zwischen ${min} und ${max} sein`);
        }
    };

    bereich('Reparieren ab %', c.reparieren.startProzent, 1, 99);
    zahl('Reparieren bis %', c.reparieren.fortsetzenProzent, 1, 100);
    if (c.reparieren.fortsetzenProzent <= c.reparieren.startProzent[1]) {
        throw new Error('Reparieren bis % muss größer sein als der obere Wert von Reparieren ab %');
    }
    zahl('Notfall %', c.reparieren.notfallProzent, 1, 99);
    zahl('Ziel-Auswahl Anzahl', c.kampf.zielAuswahlAnzahl, 1, 20);
    bereich('Klickverzögerung', c.kampf.klickVerzoegerungMs, 50, 10000);
    bereich('Kreisradius', c.kampf.kreisRadius, 50, 5000);
    bereich('Kamikaze-Durchflug-Verzögerung', c.kamikaze.durchflugVerzoegerungMs, 0, 120000);
    bereich('Pause zwischen Wellen', c.pausen.zwischenWellenMs, 0, 3600000);
    bereich('Pause nach Gate', c.pausen.nachGateMs, 0, 86400000);
    bereich('Tippgeschwindigkeit', c.chat.tippZeichenProSekunde, 1, 30);
    zahl('Max. Tode pro Gate', c.limits.maxToedeProGate, 0, 100);
    zahl('Max. Tode pro Stunde', c.limits.maxToedeProStunde, 0, 100);
    zahl('Hänger-Minuten', c.limits.haengerMinuten, 1, 120);
    for (const [k, v] of Object.entries(c.limits.uridiumProTag)) zahl(`Uridium-Limit ${k}`, v, 0);
    if (!Array.isArray(c.chat.vorlagen) || c.chat.vorlagen.length > 3) {
        throw new Error('Es sind höchstens 3 Chat-Vorlagen möglich');
    }
    for (const gate of ['alpha', 'beta', 'gamma'] as const) {
        const m = c.munition[gate];
        bereich(`Munitionswechsel ${gate}`, m.standard.wechselBei, 0, 100);
        for (const [welle, regel] of Object.entries(m.wellen)) {
            const n = Number(welle);
            if (!Number.isInteger(n) || n < 1 || n > 10) throw new Error(`Ungültige Welle ${welle} bei ${gate}`);
            if (regel.wechselBei) bereich(`Munitionswechsel ${gate} Welle ${welle}`, regel.wechselBei, 0, 100);
        }
    }
    const zeit = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!zeit.test(c.zusammenfassung.uhrzeit)) throw new Error('Uhrzeit der Zusammenfassung im Format HH:MM');
    for (const e of c.zeitplan) {
        if (!zeit.test(e.von) || !zeit.test(e.bis)) throw new Error(`Zeitplan ${e.id}: Zeiten im Format HH:MM`);
        if (!e.tage.length || e.tage.some((t) => t < 1 || t > 7)) throw new Error(`Zeitplan ${e.id}: Tage 1–7`);
    }
}
