import type { GameClient, GameClientEvents, GateBauErgebnis, BoosterKauf } from './GameClient';
import type { ChatKanal, GateTyp, PetGear, SpielZustand } from './types';

/**
 * Anbindung an das echte Spiel (Krypton Online im Browser über Playwright).
 *
 * NOCH NICHT FERTIG: Wie das Spiel NPCs, HP, PET und Chat überträgt, steht erst nach der
 * HAR-Aufnahme fest. Bis dahin wirft jede Methode einen Fehler, damit nichts im echten Spiel passiert.
 *
 * Geplanter Aufbau:
 *  - Playwright startet headless Chromium und loggt sich ein
 *  - page.on('websocket') liest die Nachrichten mit und baut daraus den SpielZustand
 *  - Aktionen werden als Klicks/Tasten im Spielfenster ausgeführt
 */
export class KryptonClient implements GameClient {
    readonly name = 'Krypton Online';

    private fehlt(): never {
        throw new Error('Der echte Spiel-Client ist noch nicht fertig. Dafür wird die HAR-Aufnahme gebraucht. Bis dahin GAME_MODE="sim" nutzen.');
    }

    async verbinden(): Promise<void> {
        this.fehlt();
    }
    async trennen(): Promise<void> {
        /* nichts zu tun */
    }
    istVerbunden(): boolean {
        return false;
    }
    zustand(): SpielZustand | null {
        return null;
    }
    on<E extends keyof GameClientEvents>(_e: E, _l: GameClientEvents[E]): void {
        /* noch keine Ereignisse */
    }
    off<E extends keyof GameClientEvents>(_e: E, _l: GameClientEvents[E]): void {
        /* noch keine Ereignisse */
    }
    async zielWaehlen(_id: number): Promise<void> {
        this.fehlt();
    }
    async angreifen(): Promise<void> {
        this.fehlt();
    }
    async angriffStoppen(): Promise<void> {
        this.fehlt();
    }
    async fliegenZu(_x: number, _y: number): Promise<void> {
        this.fehlt();
    }
    async munitionWaehlen(_t: string): Promise<void> {
        this.fehlt();
    }
    async raketeWaehlen(_t: string): Promise<void> {
        this.fehlt();
    }
    async raketeFeuern(): Promise<void> {
        this.fehlt();
    }
    async petStarten(): Promise<void> {
        this.fehlt();
    }
    async petGearWaehlen(_g: PetGear): Promise<void> {
        this.fehlt();
    }
    async petReparieren(): Promise<void> {
        this.fehlt();
    }
    async schiffReparieren(): Promise<void> {
        this.fehlt();
    }
    async gateBetreten(_g: GateTyp): Promise<void> {
        this.fehlt();
    }
    async gateBauen(_g: GateTyp, _b: number, _e: boolean): Promise<GateBauErgebnis> {
        this.fehlt();
    }
    async gateAufMapStellen(_g: GateTyp): Promise<void> {
        this.fehlt();
    }
    async boosterKaufen(_t: BoosterKauf['typ']): Promise<BoosterKauf> {
        this.fehlt();
    }
    async boosterAktiv(_t: BoosterKauf['typ']): Promise<boolean> {
        this.fehlt();
    }
    async skylabPromeriumSenden(): Promise<number> {
        this.fehlt();
    }
    async laserUpgraden(): Promise<boolean> {
        this.fehlt();
    }
    async chatSenden(_k: ChatKanal, _t: string, _an?: string): Promise<void> {
        this.fehlt();
    }
    async screenshot(): Promise<Buffer | null> {
        return null;
    }
}
