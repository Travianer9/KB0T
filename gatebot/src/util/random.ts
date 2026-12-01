/** Bereich [min, max], z. B. [300, 2000] für 0,3–2 s. */
export type Range = [number, number];

let rng: () => number = Math.random;

/** Nur für Tests: feste Zufallsquelle setzen. */
export function setRandomSource(source: () => number): void {
    rng = source;
}

export function random(): number {
    return rng();
}

export function between(range: Range): number {
    const [min, max] = range[0] <= range[1] ? range : [range[1], range[0]];
    return min + (max - min) * rng();
}

export function intBetween(range: Range): number {
    return Math.round(between(range));
}

export function pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('pick() auf leerer Liste');
    return items[Math.floor(rng() * items.length)];
}

/**
 * Leicht verrauschter Wert um einen Mittelwert, nie kleiner als 0.
 * Wird z. B. für Klickpositionen genutzt, damit nie exakt gleich geklickt wird.
 */
export function jitter(value: number, spread: number): number {
    return Math.max(0, value + (rng() * 2 - 1) * spread);
}

/** Wert im Bereich, Häufung in der Mitte (Mittel aus 3 Zufallszahlen). Wirkt natürlicher als gleichverteilt. */
export function humanBetween(range: Range): number {
    let sum = 0;
    for (let i = 0; i < 3; i++) sum += rng();
    const t = sum / 3;
    const [min, max] = range[0] <= range[1] ? range : [range[1], range[0]];
    return min + (max - min) * t;
}
