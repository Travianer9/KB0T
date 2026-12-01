import type { GameClient, GameClientEvents, GateBauErgebnis, BoosterKauf } from './GameClient';
import type { ChatKanal, GateTyp, PetGear, SpielZustand } from './types';
import type { Logger } from '../util/log';

/**
 * Trockenlauf: liest den Zustand vom echten Client, führt aber keine Aktion aus.
 * Jede Aktion wird nur ins Log geschrieben ("würde jetzt …").
 * Verbinden, Trennen, Zustand, Chat-Empfang und Screenshot laufen normal weiter.
 */
export class DryRunClient implements GameClient {
    readonly name: string;
    /** Die letzten geplanten Aktionen, für /bot status */
    readonly letzte: string[] = [];

    constructor(
        private readonly inner: GameClient,
        private readonly log: Logger,
    ) {
        this.name = `${inner.name} (Trockenlauf)`;
    }

    /** Der echte Client dahinter */
    get basis(): GameClient {
        return this.inner;
    }

    private zuletzt = { text: '', am: 0 };

    private wuerde(text: string): void {
        // Gleiche Aktion kurz hintereinander nur einmal aufschreiben (im Trockenlauf ändert sich das Spiel ja nicht)
        const now = Date.now();
        if (text === this.zuletzt.text && now - this.zuletzt.am < 10000) return;
        this.zuletzt = { text, am: now };
        this.log.info(`[Trockenlauf] würde ${text}`);
        this.letzte.unshift(`${new Date().toLocaleTimeString('de-CH')} ${text}`);
        if (this.letzte.length > 15) this.letzte.pop();
    }

    verbinden(): Promise<void> {
        return this.inner.verbinden();
    }
    trennen(): Promise<void> {
        return this.inner.trennen();
    }
    istVerbunden(): boolean {
        return this.inner.istVerbunden();
    }
    zustand(): SpielZustand | null {
        return this.inner.zustand();
    }
    on<E extends keyof GameClientEvents>(e: E, l: GameClientEvents[E]): void {
        this.inner.on(e, l);
    }
    off<E extends keyof GameClientEvents>(e: E, l: GameClientEvents[E]): void {
        this.inner.off(e, l);
    }
    screenshot(): Promise<Buffer | null> {
        return this.inner.screenshot();
    }

    async zielWaehlen(id: number): Promise<void> {
        this.wuerde(`NPC ${id} anvisieren`);
    }
    async angreifen(): Promise<void> {
        this.wuerde('angreifen');
    }
    async angriffStoppen(): Promise<void> {
        this.wuerde('Angriff stoppen');
    }
    async fliegenZu(x: number, y: number): Promise<void> {
        this.wuerde(`fliegen zu ${x}/${y}`);
    }
    async munitionWaehlen(t: string): Promise<void> {
        this.wuerde(`Munition ${t} wählen`);
    }
    async raketeWaehlen(t: string): Promise<void> {
        this.wuerde(`Rakete ${t} wählen`);
    }
    async raketeFeuern(): Promise<void> {
        this.wuerde('Rakete feuern');
    }
    async petStarten(): Promise<void> {
        this.wuerde('PET starten');
    }
    async petGearWaehlen(g: PetGear): Promise<void> {
        this.wuerde(`PET auf ${g} stellen`);
    }
    async petReparieren(): Promise<void> {
        this.wuerde('PET reparieren');
    }
    async schiffReparieren(): Promise<void> {
        this.wuerde('Schiff reparieren');
    }
    async gateBetreten(g: GateTyp): Promise<void> {
        this.wuerde(`${g}-Gate betreten`);
    }
    async gateBauen(g: GateTyp, b: number): Promise<GateBauErgebnis> {
        this.wuerde(`${g}-Gate freiklicken (max. ${b} Uridium)`);
        return { fertig: false, uridiumAusgegeben: 0, extraEnergieVerbraucht: 0 };
    }
    async gateAufMapStellen(g: GateTyp): Promise<void> {
        this.wuerde(`${g}-Gate auf die Map stellen`);
    }
    async boosterKaufen(t: BoosterKauf['typ']): Promise<BoosterKauf> {
        this.wuerde(`Booster ${t} kaufen`);
        return { typ: t, kostenUridium: 0 };
    }
    boosterAktiv(t: BoosterKauf['typ']): Promise<boolean> {
        return this.inner.boosterAktiv(t);
    }
    async skylabPromeriumSenden(): Promise<number> {
        this.wuerde('Promerium aus dem Skylab senden');
        return 0;
    }
    async laserUpgraden(): Promise<boolean> {
        this.wuerde('Laser upgraden');
        return false;
    }
    async chatSenden(k: ChatKanal, t: string, an?: string): Promise<void> {
        this.wuerde(`im ${k}-Chat${an ? ` an ${an}` : ''} schreiben: "${t}"`);
    }
}
