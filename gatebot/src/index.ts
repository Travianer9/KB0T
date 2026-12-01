import fs from 'fs';
import path from 'path';
import { ConfigStore } from './config/ConfigStore';
import { Bus } from './core/Bus';
import { Engine } from './core/Engine';
import { DiscordBot } from './discord/DiscordBot';
import { DryRunClient } from './game/DryRunClient';
import type { GameClient } from './game/GameClient';
import { KryptonClient } from './game/KryptonClient';
import { SimGame } from './game/SimGame';
import { Profil } from './profile/Profil';
import { Limits } from './safety/Limits';
import { Zeitplan } from './schedule/Zeitplan';
import { Statistik } from './stats/Statistik';
import { realClock } from './util/clock';
import { logger } from './util/log';

const log = logger('main');

function env(name: string, pflicht = true): string {
    const v = process.env[name]?.trim() ?? '';
    if (pflicht && !v) {
        log.error(`${name} fehlt in der .env`);
        process.exit(1);
    }
    return v;
}

async function main(): Promise<void> {
    if (fs.existsSync('.env')) process.loadEnvFile('.env');

    const dataDir = path.resolve(env('DATA_DIR', false) || './data');
    fs.mkdirSync(dataDir, { recursive: true });

    const modus = env('GAME_MODE', false) || 'sim';
    const spielername = env('KRYPTON_SPIELERNAME', false) || 'Pilot';

    const clock = realClock;
    const bus = new Bus();
    const config = new ConfigStore(dataDir);
    const profil = new Profil(dataDir);
    const limits = new Limits(dataDir, config, clock);
    const zeitplan = new Zeitplan(config, clock);
    const statistik = new Statistik(dataDir, clock);

    // Spiel-Client: echte Verbindung oder Simulation; der Trockenlauf legt sich darum
    const basis: GameClient = modus === 'krypton' ? new KryptonClient() : new SimGame(clock, spielername, true);
    const trocken = new DryRunClient(basis, logger('trockenlauf'));
    const clientFabrik = () => (config.get().allgemein.trockenlauf ? trocken : basis);

    const engine = new Engine(clientFabrik, config, profil, limits, zeitplan, statistik, bus, clock, spielername);

    const discord = new DiscordBot(
        { token: env('DISCORD_TOKEN'), guildId: env('DISCORD_GUILD_ID'), ownerId: env('OWNER_ID'), dataDir },
        engine,
        config,
        statistik,
        limits,
        zeitplan,
        profil,
        bus,
        clock,
    );

    log.info(`Spiel: ${basis.name} · Daten: ${dataDir}`);
    await discord.starten();

    let beendet = false;
    const beenden = async (signal: string) => {
        if (beendet) return;
        beendet = true;
        log.info(`${signal} erhalten, fahre herunter …`);
        await engine.stoppen('Server wird neu gestartet').catch(() => undefined);
        profil.speichern();
        await discord.beenden().catch(() => undefined);
        process.exit(0);
    };
    process.on('SIGINT', () => void beenden('SIGINT'));
    process.on('SIGTERM', () => void beenden('SIGTERM'));
    process.on('unhandledRejection', (err) => log.error('Unbehandelter Fehler', err));
}

void main();
