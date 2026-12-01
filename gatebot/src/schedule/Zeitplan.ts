import type { ConfigStore } from '../config/ConfigStore';
import type { ZeitplanEintrag } from '../config/schema';
import type { GateTyp } from '../game/types';
import type { Clock } from '../util/clock';
import { between } from '../util/random';

export const TAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Wochentag (1 = Mo … 7 = So) und Minuten seit Mitternacht in Schweizer Zeit */
export function ortszeit(ms: number): { tag: number; minuten: number } {
    const teile = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Zurich',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const wd = teile.find((t) => t.type === 'weekday')!.value;
    const h = Number(teile.find((t) => t.type === 'hour')!.value);
    const m = Number(teile.find((t) => t.type === 'minute')!.value);
    const tag = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(wd) + 1;
    return { tag, minuten: h * 60 + m };
}

export function zeitInMinuten(hhmm: string): number {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
}

/** Liegt der Zeitpunkt im Eintrag? Zeitfenster über Mitternacht (z. B. 22:00–02:00) werden unterstützt. */
export function eintragAktiv(e: ZeitplanEintrag, ms: number, versatzMin = 0): boolean {
    const { tag, minuten } = ortszeit(ms);
    const von = zeitInMinuten(e.von) + versatzMin;
    const bis = zeitInMinuten(e.bis);
    if (von <= bis) return e.tage.includes(tag) && minuten >= von && minuten < bis;
    // über Mitternacht: Beginn am Tag selbst, Ende am Folgetag
    const vortag = tag === 1 ? 7 : tag - 1;
    return (e.tage.includes(tag) && minuten >= von) || (e.tage.includes(vortag) && minuten < bis);
}

export function eintragText(e: ZeitplanEintrag): string {
    const tage = e.tage.map((t) => TAGE[t - 1]).join(', ');
    return `\`${e.id}\` ${tage} ${e.von}–${e.bis} · ${e.gate[0].toUpperCase()}${e.gate.slice(1)}`;
}

/**
 * Kalender: Was soll jetzt gespielt werden?
 * Jedes Zeitfenster bekommt beim ersten Prüfen einen zufälligen Startversatz (z. B. 0–10 min),
 * damit der Bot nicht jeden Tag auf die Minute genau startet.
 */
export class Zeitplan {
    private versatz = new Map<string, { tag: string; min: number }>();

    constructor(
        private readonly config: ConfigStore,
        private readonly clock: Clock,
    ) {}

    aktuellesGate(): { gate: GateTyp; eintrag: ZeitplanEintrag } | null {
        const now = this.clock.now();
        const heute = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Europe/Zurich' });
        for (const e of this.config.get().zeitplan) {
            let v = this.versatz.get(e.id);
            if (!v || v.tag !== heute) {
                v = { tag: heute, min: Math.round(between(this.config.get().allgemein.startVersatzMin)) };
                this.versatz.set(e.id, v);
            }
            if (eintragAktiv(e, now, v.min)) return { gate: e.gate, eintrag: e };
        }
        return null;
    }

    hinzufuegen(e: Omit<ZeitplanEintrag, 'id'>): ZeitplanEintrag {
        const ids = new Set(this.config.get().zeitplan.map((x) => x.id));
        let n = 1;
        while (ids.has(`p${n}`)) n++;
        const eintrag: ZeitplanEintrag = { ...e, id: `p${n}` };
        this.config.aktualisieren((c) => c.zeitplan.push(eintrag));
        return eintrag;
    }

    entfernen(id: string): boolean {
        const vorher = this.config.get().zeitplan.length;
        this.config.aktualisieren((c) => {
            c.zeitplan = c.zeitplan.filter((x) => x.id !== id);
        });
        return this.config.get().zeitplan.length < vorher;
    }
}

/** Liest Tage wie "mo-fr", "sa,so", "täglich", "1-5" */
export function tageLesen(text: string): number[] {
    const t = text.toLowerCase().replace(/\s/g, '');
    if (['täglich', 'taeglich', 'alle', 'jeden'].includes(t)) return [1, 2, 3, 4, 5, 6, 7];
    const namen = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
    const nummer = (s: string): number => {
        const i = namen.indexOf(s.slice(0, 2));
        if (i >= 0) return i + 1;
        const n = Number(s);
        if (Number.isInteger(n) && n >= 1 && n <= 7) return n;
        throw new Error(`Unbekannter Tag: ${s}`);
    };
    const tage = new Set<number>();
    for (const teil of t.split(',').filter(Boolean)) {
        if (teil.includes('-')) {
            const [a, b] = teil.split('-').map(nummer);
            for (let i = a; ; i = (i % 7) + 1) {
                tage.add(i);
                if (i === b) break;
            }
        } else {
            tage.add(nummer(teil));
        }
    }
    if (tage.size === 0) throw new Error('Keine Tage angegeben');
    return [...tage].sort((a, b) => a - b);
}
