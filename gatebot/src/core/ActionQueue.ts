/**
 * Geplante Aktionen mit Verzögerung.
 * Die Logik entscheidet in jedem Tick, was zu tun ist, und plant Aktionen mit
 * menschlicher Verzögerung ein. So ist alles ohne echtes Warten testbar.
 */
interface Planned {
    at: number;
    label: string;
    run: () => void | Promise<void>;
}

export class ActionQueue {
    private items: Planned[] = [];

    schedule(at: number, label: string, run: () => void | Promise<void>): void {
        this.items.push({ at, label, run });
        this.items.sort((a, b) => a.at - b.at);
    }

    has(label: string): boolean {
        return this.items.some((i) => i.label === label);
    }

    cancel(label: string): void {
        this.items = this.items.filter((i) => i.label !== label);
    }

    clear(): void {
        this.items = [];
    }

    get size(): number {
        return this.items.length;
    }

    /** Führt alle fälligen Aktionen aus. Fehler werden an onError gegeben, nicht geworfen. */
    async runDue(now: number, onError: (label: string, err: unknown) => void): Promise<void> {
        while (this.items.length > 0 && this.items[0].at <= now) {
            const item = this.items.shift()!;
            try {
                await item.run();
            } catch (err) {
                onError(item.label, err);
            }
        }
    }
}
