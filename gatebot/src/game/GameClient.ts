import type { ChatKanal, ChatNachricht, GateTyp, PetGear, SpielZustand, VerbindungsGrund } from './types';

export interface GameClientEvents {
    chat: (msg: ChatNachricht) => void;
    getrennt: (grund: VerbindungsGrund) => void;
    /** Nachricht vom Server, die der Client nicht versteht (z. B. nach einem Spiel-Update) */
    unbekannt: (beschreibung: string) => void;
}

export interface BoosterKauf {
    typ: 'ep' | 'ehre' | 'schild' | 'schaden';
    kostenUridium: number;
}

export interface GateBauErgebnis {
    fertig: boolean;
    uridiumAusgegeben: number;
    extraEnergieVerbraucht: number;
}

/**
 * Alles, was der Bot im Spiel tun kann.
 * Zwei Umsetzungen:
 *  - SimGame: simuliertes Gate zum Testen
 *  - KryptonClient: das echte Spiel (wird nach der HAR-Aufnahme fertig gebaut)
 */
export interface GameClient {
    readonly name: string;

    verbinden(): Promise<void>;
    trennen(): Promise<void>;
    istVerbunden(): boolean;

    /** Aktueller Zustand oder null, solange keine Daten da sind */
    zustand(): SpielZustand | null;

    on<E extends keyof GameClientEvents>(event: E, listener: GameClientEvents[E]): void;
    off<E extends keyof GameClientEvents>(event: E, listener: GameClientEvents[E]): void;

    // Kampf
    zielWaehlen(npcId: number): Promise<void>;
    angreifen(): Promise<void>;
    angriffStoppen(): Promise<void>;
    fliegenZu(x: number, y: number): Promise<void>;
    munitionWaehlen(typ: string): Promise<void>;
    raketeWaehlen(typ: string): Promise<void>;
    raketeFeuern(): Promise<void>;

    // PET
    petStarten(): Promise<void>;
    petGearWaehlen(gear: PetGear): Promise<void>;
    petReparieren(): Promise<void>;

    // Gate und Tod
    schiffReparieren(): Promise<void>;
    gateBetreten(gate: GateTyp): Promise<void>;

    // Konto
    gateBauen(gate: GateTyp, budgetUridium: number, extraEnergieZuerst: boolean): Promise<GateBauErgebnis>;
    gateAufMapStellen(gate: GateTyp): Promise<void>;
    boosterKaufen(typ: BoosterKauf['typ']): Promise<BoosterKauf>;
    /** Liefert true, wenn der Booster noch aktiv ist */
    boosterAktiv(typ: BoosterKauf['typ']): Promise<boolean>;
    skylabPromeriumSenden(): Promise<number>;
    laserUpgraden(): Promise<boolean>;

    // Chat
    chatSenden(kanal: ChatKanal, text: string, an?: string): Promise<void>;

    /** Screenshot des Spielfensters als PNG */
    screenshot(): Promise<Buffer | null>;
}
