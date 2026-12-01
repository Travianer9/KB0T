import { abstand, Npc, Punkt } from '../game/types';
import { pick } from '../util/random';

/**
 * Wählt zufällig eins der `anzahl` nächsten NPCs.
 * `ausser` = IDs, die nicht gewählt werden sollen (z. B. gerade zerstört).
 */
export function zielWaehlen(schiff: Punkt, npcs: Npc[], anzahl: number, ausser: Set<number> = new Set()): Npc | null {
    const kandidaten = npcs
        .filter((n) => n.hp > 0 && !ausser.has(n.id))
        .sort((a, b) => abstand(schiff, a) - abstand(schiff, b))
        .slice(0, Math.max(1, anzahl));
    return kandidaten.length > 0 ? pick(kandidaten) : null;
}
