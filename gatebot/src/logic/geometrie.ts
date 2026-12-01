import { abstand, Npc, Punkt } from '../game/types';
import { between, random } from '../util/random';

export function mittelpunkt(punkte: Punkt[]): Punkt | null {
    if (punkte.length === 0) return null;
    const s = punkte.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
    return { x: s.x / punkte.length, y: s.y / punkte.length };
}

export function naechsterAbstand(von: Punkt, npcs: Npc[]): number {
    let min = Number.POSITIVE_INFINITY;
    for (const n of npcs) min = Math.min(min, abstand(von, n));
    return min;
}

function begrenzen(p: Punkt, groesse: { breite: number; hoehe: number }, rand = 150): Punkt {
    return {
        x: Math.min(groesse.breite - rand, Math.max(rand, p.x)),
        y: Math.min(groesse.hoehe - rand, Math.max(rand, p.y)),
    };
}

/**
 * Punkt, an dem das Schiff mindestens `mindestAbstand` von allen NPCs entfernt ist.
 * Probiert mehrere Richtungen (weg von der Gruppe zuerst) und nimmt den Punkt mit dem größten Abstand.
 * Am Rand der Map wird automatisch zur Seite ausgewichen.
 */
export function fluchtPunkt(
    schiff: Punkt,
    npcs: Npc[],
    mindestAbstand: number,
    groesse: { breite: number; hoehe: number },
): Punkt {
    const mitte = mittelpunkt(npcs);
    if (!mitte) return schiff;

    let basisWinkel = Math.atan2(schiff.y - mitte.y, schiff.x - mitte.x);
    if (abstand(schiff, mitte) < 1) basisWinkel = random() * Math.PI * 2;

    const strecke = mindestAbstand + between([150, 400]);
    let bester: Punkt = schiff;
    let besterAbstand = -1;

    // 0°, ±30°, ±60°, ±90°, ±120°, 180° – in dieser Reihenfolge
    const versuche = [0, 30, -30, 60, -60, 90, -90, 120, -120, 180];
    for (const grad of versuche) {
        const w = basisWinkel + (grad * Math.PI) / 180 + (random() - 0.5) * 0.2;
        const kandidat = begrenzen({ x: schiff.x + Math.cos(w) * strecke, y: schiff.y + Math.sin(w) * strecke }, groesse);
        const a = naechsterAbstand(kandidat, npcs);
        if (a >= mindestAbstand) return kandidat;
        if (a > besterAbstand) {
            besterAbstand = a;
            bester = kandidat;
        }
    }
    return bester;
}

/** Nächster Punkt auf einem Kreis um das Ziel, in Flugrichtung weitergedreht */
export function kreisPunkt(
    ziel: Punkt,
    schiff: Punkt,
    radius: number,
    richtung: 1 | -1,
    groesse: { breite: number; hoehe: number },
): Punkt {
    const winkel = Math.atan2(schiff.y - ziel.y, schiff.x - ziel.x);
    const schritt = ((between([35, 65]) * Math.PI) / 180) * richtung;
    const w = winkel + schritt;
    return begrenzen({ x: ziel.x + Math.cos(w) * radius, y: ziel.y + Math.sin(w) * radius }, groesse);
}

/** Endpunkt eines Durchflugs: vom Schiff durch die Mitte der Gruppe auf die andere Seite */
export function durchflugPunkt(
    schiff: Punkt,
    gruppe: Punkt,
    ueberhang: number,
    groesse: { breite: number; hoehe: number },
): Punkt {
    const w = Math.atan2(gruppe.y - schiff.y, gruppe.x - schiff.x);
    return begrenzen({ x: gruppe.x + Math.cos(w) * ueberhang, y: gruppe.y + Math.sin(w) * ueberhang }, groesse);
}
