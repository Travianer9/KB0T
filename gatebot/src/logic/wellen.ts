import type { GateTyp, Npc } from '../game/types';

/**
 * Taktik pro Welle.
 * Alpha, Beta und Gamma haben dieselben Wellen wie im Original-DarkOrbit:
 *  1 Streuner · 2 Lordakia · 3 Mordon · 4 Saimon · 5 Devolarium
 *  6 Kristallin · 7 Sibelon · 8 Sibelonit · 9 Kristallon · 10 Protegit
 *
 * Die Taktik wird zuerst am NPC-Namen erkannt, die Wellennummer ist nur die Rückfallebene.
 */

export type Taktik =
    /** Stehen bleiben, NPC anvisieren, Kamikaze auslösen, Schiff schießt mit */
    | 'kamikaze_stehen'
    /** Wegfliegen, Ziel anvisiert halten, bei bereitem Gear durchfliegen. Nur Kamikaze tötet. */
    | 'kamikaze_durchflug'
    /** Normaler Kampf mit Zielwahl, Munitionswechsel und Reparieren */
    | 'kampf';

export interface WellenInfo {
    nummer: number;
    alien: string;
    taktik: Taktik;
    /** Wie oft das Kamikaze mindestens ausgelöst werden soll (bei kamikaze_stehen) */
    kamikazeAnzahl: number;
}

const WELLEN: { alien: string; taktik: Taktik }[] = [
    { alien: 'Streuner', taktik: 'kamikaze_stehen' },
    { alien: 'Lordakia', taktik: 'kamikaze_stehen' },
    { alien: 'Mordon', taktik: 'kamikaze_stehen' },
    { alien: 'Saimon', taktik: 'kamikaze_stehen' },
    { alien: 'Devolarium', taktik: 'kampf' },
    { alien: 'Kristallin', taktik: 'kamikaze_durchflug' },
    { alien: 'Sibelon', taktik: 'kampf' },
    { alien: 'Sibelonit', taktik: 'kamikaze_durchflug' },
    { alien: 'Kristallon', taktik: 'kampf' },
    { alien: 'Protegit', taktik: 'kampf' },
];

export const BEKANNTE_ALIENS = WELLEN.map((w) => w.alien);

/** Normalisiert NPC-Namen wie "-=[ Sibelonit ]=-" oder "..::{ Boss Mordon }::.." */
export function alienName(npcName: string): string | null {
    const sauber = npcName.replace(/[^a-zA-ZäöüÄÖÜ ]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    // Längere Namen zuerst prüfen, damit "Sibelonit" nicht als "Sibelon" erkannt wird
    const sortiert = [...BEKANNTE_ALIENS].sort((a, b) => b.length - a.length);
    for (const alien of sortiert) {
        if (new RegExp(`\\b${alien.toLowerCase()}\\b`).test(sauber)) return alien;
    }
    return null;
}

function taktikFuerAlien(alien: string): Taktik | null {
    return WELLEN.find((w) => w.alien === alien)?.taktik ?? null;
}

function kamikazeAnzahl(gate: GateTyp, nummer: number): number {
    // Mordons in Beta und Gamma: zweimal Kamikaze
    return nummer === 3 && (gate === 'beta' || gate === 'gamma') ? 2 : 1;
}

/**
 * Bestimmt die Welle. Erkennung über die Namen der NPCs auf der Map.
 * Gibt die unbekannten Namen zurück, damit der Bot stoppen kann.
 */
export function welleBestimmen(
    gate: GateTyp,
    welleVomSpiel: number | null,
    npcs: Npc[],
): { info: WellenInfo | null; unbekannt: string[] } {
    const unbekannt = new Set<string>();
    const zaehler = new Map<string, number>();
    for (const npc of npcs) {
        const alien = alienName(npc.name);
        if (alien) zaehler.set(alien, (zaehler.get(alien) ?? 0) + 1);
        else unbekannt.add(npc.name);
    }

    // Häufigstes bekanntes Alien bestimmt die Taktik
    let haeufigstes: string | null = null;
    let max = 0;
    for (const [alien, n] of zaehler) {
        if (n > max) {
            max = n;
            haeufigstes = alien;
        }
    }

    if (haeufigstes) {
        const index = WELLEN.findIndex((w) => w.alien === haeufigstes);
        const nummer = welleVomSpiel ?? index + 1;
        return {
            info: {
                nummer,
                alien: haeufigstes,
                taktik: taktikFuerAlien(haeufigstes)!,
                kamikazeAnzahl: kamikazeAnzahl(gate, index + 1),
            },
            unbekannt: [...unbekannt],
        };
    }

    if (welleVomSpiel !== null && welleVomSpiel >= 1 && welleVomSpiel <= WELLEN.length) {
        const w = WELLEN[welleVomSpiel - 1];
        return {
            info: { nummer: welleVomSpiel, alien: w.alien, taktik: w.taktik, kamikazeAnzahl: kamikazeAnzahl(gate, welleVomSpiel) },
            unbekannt: [...unbekannt],
        };
    }

    return { info: null, unbekannt: [...unbekannt] };
}

export const ANZAHL_WELLEN = WELLEN.length;
