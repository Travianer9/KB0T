import { EventEmitter } from 'events';
import type { ChatNachricht, GateTyp } from '../game/types';

/**
 * Verbindung zwischen Spiel-Teil und Discord-Teil.
 * Beide laufen im selben Prozess und reden nur über diese Ereignisse miteinander.
 */

export type BotStatus = 'gestoppt' | 'laeuft' | 'pausiert' | 'wartet_zeitplan' | 'verbindet' | 'fehler';

export interface Warnung {
    titel: string;
    text: string;
    /** true = Bot wurde gestoppt */
    gestoppt: boolean;
    screenshot?: Buffer | null;
}

export interface GateAbschluss {
    gate: GateTyp;
    erfolgreich: boolean;
    dauerMs: number;
    uridiumAusgegeben: number;
    uridiumVerdient: number;
    ehre: number;
    ep: number;
    tode: number;
}

export interface BusEvents {
    status: (status: BotStatus, grund?: string) => void;
    warnung: (w: Warnung) => void;
    erwaehnung: (msg: ChatNachricht) => void;
    gateFertig: (g: GateAbschluss) => void;
    info: (text: string) => void;
}

export class Bus {
    private emitter = new EventEmitter();

    constructor() {
        this.emitter.setMaxListeners(50);
    }

    on<E extends keyof BusEvents>(event: E, listener: BusEvents[E]): void {
        this.emitter.on(event, listener as (...args: unknown[]) => void);
    }

    off<E extends keyof BusEvents>(event: E, listener: BusEvents[E]): void {
        this.emitter.off(event, listener as (...args: unknown[]) => void);
    }

    emit<E extends keyof BusEvents>(event: E, ...args: Parameters<BusEvents[E]>): void {
        this.emitter.emit(event, ...args);
    }
}
