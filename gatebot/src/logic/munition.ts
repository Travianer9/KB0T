import type { MunitionsRegel } from '../config/schema';
import { Npc, prozent } from '../game/types';
import { between } from '../util/random';

/**
 * Entscheidet, welche Munition und Rakete auf ein Ziel geschossen wird.
 *
 *  - Ziel hat Schild → Start-Munition (z. B. SAB)
 *  - Schild fällt unter die Wechselgrenze (pro Ziel zufällig, z. B. 0–5 %) → gewählte Munition
 *  - Schild lädt sich wieder deutlich auf (Grenze + 10 %) → zurück auf Start-Munition
 */
export class MunitionsWahl {
    private zielId: number | null = null;
    private grenze = 0;
    private phase: 'start' | 'danach' = 'start';

    neuesZiel(npc: Npc, regel: MunitionsRegel): void {
        this.zielId = npc.id;
        this.grenze = between(regel.wechselBei);
        this.phase = npc.schildMax > 0 && prozent(npc.schild, npc.schildMax) > this.grenze ? 'start' : 'danach';
    }

    /** Gibt die gewünschte Munition und Rakete für den aktuellen Zustand des Ziels zurück */
    gewuenscht(npc: Npc, regel: MunitionsRegel): { munition: string; rakete: string } {
        if (npc.id !== this.zielId) this.neuesZiel(npc, regel);

        const schildProzent = npc.schildMax > 0 ? prozent(npc.schild, npc.schildMax) : 0;
        if (this.phase === 'start' && schildProzent <= this.grenze) this.phase = 'danach';
        else if (this.phase === 'danach' && schildProzent > this.grenze + 10) this.phase = 'start';

        return this.phase === 'start'
            ? { munition: regel.start, rakete: regel.raketeStart }
            : { munition: regel.danach, rakete: regel.raketeDanach };
    }

    get aktuelleGrenze(): number {
        return this.grenze;
    }
}
