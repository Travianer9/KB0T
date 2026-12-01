/**
 * Spielzustand, wie ihn der Bot sieht.
 * Der Spiel-Teil (KryptonClient) füllt diese Daten aus dem Netzwerkverkehr.
 * Die genauen Felder werden nach der HAR-Aufnahme angepasst.
 */

export type GateTyp = 'alpha' | 'beta' | 'gamma';
export const GATE_TYPEN: GateTyp[] = ['alpha', 'beta', 'gamma'];

export type ChatKanal = 'global' | 'clan' | 'gruppe' | 'privat' | 'sonstig';

export interface Punkt {
    x: number;
    y: number;
}

export interface Schiff extends Punkt {
    hp: number;
    hpMax: number;
    schild: number;
    schildMax: number;
    /** Zeitpunkt des letzten erhaltenen Treffers (ms) */
    letzterTrefferAm: number;
    bewegtSich: boolean;
    greiftAn: boolean;
    zielId: number | null;
    munition: string | null;
    rakete: string | null;
}

export interface Npc extends Punkt {
    id: number;
    name: string;
    hp: number;
    hpMax: number;
    schild: number;
    schildMax: number;
}

export type PetGear = 'passiv' | 'kamikaze' | 'sonstig';

export interface Pet {
    vorhanden: boolean;
    /** false = zerstört, muss repariert werden */
    intakt: boolean;
    /** true = PET ist gestartet und fliegt mit */
    aktiv: boolean;
    gear: PetGear | null;
    /** Zeitpunkt, ab dem das Kamikaze-Gear wieder bereit ist (ms) */
    kamikazeBereitAb: number;
    /** Kamikaze wurde aktiviert und hat noch nicht ausgelöst */
    kamikazeLaeuft: boolean;
}

export interface Konto {
    uridium: number;
    credits: number;
    ehre: number;
    ep: number;
    extraEnergie: number;
}

export interface SpielZustand {
    /** Aktuelle Map, z. B. "1-1" oder "GG Alpha" */
    map: string;
    /** Größe der Map in Spiel-Einheiten */
    mapGroesse: { breite: number; hoehe: number };
    gate: GateTyp | null;
    /** Welle im Gate, 1-basiert; null außerhalb eines Gates */
    welle: number | null;
    /** true, wenn die Welle im Gate abgeschlossen ist und die nächste noch nicht gespawnt hat */
    welleFertig: boolean;
    /** true, wenn alle Wellen des Gates geschafft sind */
    gateFertig: boolean;
    schiff: Schiff;
    /** Verbleibende Leben im Gate */
    leben: number | null;
    npcs: Npc[];
    pet: Pet;
    konto: Konto;
    /** Schiff ist zerstört und wartet auf Reparatur */
    tot: boolean;
}

export interface ChatNachricht {
    kanal: ChatKanal;
    von: string;
    text: string;
    am: number;
}

export type VerbindungsGrund =
    | 'getrennt'
    | 'anderswo_eingeloggt'
    | 'wartung'
    | 'unbekannt';

export interface GateErgebnis {
    gate: GateTyp;
    erfolgreich: boolean;
}

export function prozent(wert: number, max: number): number {
    return max <= 0 ? 0 : (wert / max) * 100;
}

export function abstand(a: Punkt, b: Punkt): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}
