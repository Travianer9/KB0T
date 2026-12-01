/** Zeitquelle. In Tests läuft eine simulierte Uhr, im Betrieb die echte. */
export interface Clock {
    now(): number;
}

export const realClock: Clock = { now: () => Date.now() };

export class ManualClock implements Clock {
    constructor(private time = 0) {}
    now(): number {
        return this.time;
    }
    advance(ms: number): void {
        this.time += ms;
    }
}
