import path from 'path';
import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    Client,
    EmbedBuilder,
    Events,
    GatewayIntentBits,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import type { ConfigStore } from '../config/ConfigStore';
import type { Bus, Warnung } from '../core/Bus';
import type { Engine } from '../core/Engine';
import type { ChatNachricht, GateTyp } from '../game/types';
import type { Profil } from '../profile/Profil';
import type { Limits } from '../safety/Limits';
import { eintragText, tageLesen, Zeitplan, zeitInMinuten, ortszeit } from '../schedule/Zeitplan';
import type { Statistik, Zeitraum } from '../stats/Statistik';
import type { Clock } from '../util/clock';
import { readJson, writeJson } from '../util/jsonFile';
import { logger } from '../util/log';
import { befehlsDefinitionen } from './befehle';
import {
    EPHEMERAL,
    kategorieAnsicht,
    kategorieFormular,
    kategorieMenue,
    kategorieSpeichern,
    munitionAnsicht,
    munitionFormular,
    munitionGateMenue,
    munitionSpeichern,
    munitionZuruecksetzen,
} from './einstellungen';
import { FARBE, gateName, statistikEmbed, statusEmbed, zahl } from './format';

const log = logger('discord');

const KANAELE = ['status', 'chat', 'warnungen', 'statistik'] as const;
type KanalName = (typeof KANAELE)[number];

interface DiscordDaten {
    statusNachricht?: string;
    letzteZusammenfassung?: string;
}

const KANAL_TEXT: Record<string, string> = {
    global: 'Global',
    clan: 'Clan',
    gruppe: 'Gruppen',
    privat: 'Privat',
    sonstig: 'Spiel',
};

export interface DiscordOptionen {
    token: string;
    guildId: string;
    ownerId: string;
    dataDir: string;
}

/**
 * Discord-Teil: Befehle, Live-Status, Chat-Erwähnungen mit Antwort-Buttons, Warnungen, Statistik.
 * Reagiert ausschließlich auf die Discord-ID des Besitzers.
 */
export class DiscordBot {
    private client = new Client({ intents: [GatewayIntentBits.Guilds] });
    private kanaele: Partial<Record<KanalName, any>> = {};
    private statusNachricht: any = null;
    private daten: DiscordDaten;
    private readonly datei: string;
    private statusTimer: NodeJS.Timeout | null = null;
    private minutenTimer: NodeJS.Timeout | null = null;
    private statusVeraltet = true;
    /** Offene Erwähnungen, auf die noch geantwortet werden kann */
    private erwaehnungen = new Map<string, ChatNachricht>();
    private naechsteId = 1;

    constructor(
        private readonly opt: DiscordOptionen,
        private readonly engine: Engine,
        private readonly config: ConfigStore,
        private readonly statistik: Statistik,
        private readonly limits: Limits,
        private readonly zeitplan: Zeitplan,
        private readonly profil: Profil,
        private readonly bus: Bus,
        private readonly clock: Clock,
    ) {
        this.datei = path.join(opt.dataDir, 'discord.json');
        this.daten = readJson<DiscordDaten>(this.datei, {});
    }

    async starten(): Promise<void> {
        this.client.once(Events.ClientReady, () => void this.bereit().catch((e) => log.error('Start fehlgeschlagen', e)));
        this.client.on(Events.InteractionCreate, (i: any) => void this.interaktion(i));
        this.busEreignisse();
        await this.client.login(this.opt.token);
    }

    async beenden(): Promise<void> {
        if (this.statusTimer) clearInterval(this.statusTimer);
        if (this.minutenTimer) clearInterval(this.minutenTimer);
        await this.statusAktualisieren().catch(() => undefined);
        await this.client.destroy();
    }

    // ───────────────────────── Start ─────────────────────────

    private async bereit(): Promise<void> {
        log.info(`Eingeloggt als ${this.client.user?.tag}`);
        const guild = await this.client.guilds.fetch(this.opt.guildId);
        await guild.commands.set(befehlsDefinitionen());

        const kanaele = await guild.channels.fetch();
        for (const name of KANAELE) {
            let k = kanaele.find((c: any) => c?.type === ChannelType.GuildText && c.name === name);
            if (!k) {
                try {
                    k = await guild.channels.create({ name, type: ChannelType.GuildText });
                    log.info(`Kanal #${name} angelegt`);
                } catch {
                    log.warn(`Kanal #${name} fehlt und konnte nicht angelegt werden (Recht „Kanäle verwalten“ fehlt)`);
                }
            }
            if (k) this.kanaele[name] = k;
        }

        this.statusTimer = setInterval(() => void this.statusAktualisieren().catch((e) => log.warn('Status-Update', e)), 15000);
        this.minutenTimer = setInterval(() => void this.jedeMinute().catch((e) => log.warn('Minuten-Check', e)), 60000);
        await this.statusAktualisieren();
    }

    private busEreignisse(): void {
        this.bus.on('status', () => {
            this.statusVeraltet = true;
            void this.statusAktualisieren().catch(() => undefined);
        });
        this.bus.on('warnung', (w) => void this.warnungSenden(w).catch((e) => log.error('Warnung senden', e)));
        this.bus.on('erwaehnung', (m) => void this.erwaehnungSenden(m).catch((e) => log.error('Erwähnung senden', e)));
        this.bus.on('info', () => {
            this.statusVeraltet = true;
        });
        this.bus.on('gateFertig', () => {
            this.statusVeraltet = true;
        });
    }

    // ───────────────────────── Status ─────────────────────────

    private statusKnoepfe(): ActionRowBuilder<ButtonBuilder> {
        const s = this.engine.info().status;
        const laeuft = s === 'laeuft' || s === 'wartet_zeitplan' || s === 'verbindet';
        return new ActionRowBuilder<ButtonBuilder>().addComponents(
            laeuft
                ? new ButtonBuilder().setCustomId('st:pause').setLabel('Pause').setEmoji('⏸️').setStyle(ButtonStyle.Secondary)
                : new ButtonBuilder().setCustomId('st:start').setLabel('Start').setEmoji('▶️').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId('st:stop').setLabel('Stopp').setEmoji('⏹️').setStyle(ButtonStyle.Danger).setDisabled(s === 'gestoppt'),
            new ButtonBuilder().setCustomId('st:screenshot').setLabel('Screenshot').setEmoji('📸').setStyle(ButtonStyle.Secondary),
        );
    }

    private statusInhalt() {
        const embed = statusEmbed(this.engine.info(), this.statistik.auswerten('heute'), this.clock.now());
        return { embeds: [embed], components: [this.statusKnoepfe()] };
    }

    /** Eine einzige Nachricht in #status, die sich selbst aktualisiert */
    private async statusAktualisieren(): Promise<void> {
        const kanal = this.kanaele.status;
        if (!kanal) return;
        const info = this.engine.info();
        // Im Stillstand nur bei Änderungen aktualisieren, sonst alle 15 s
        if (!this.statusVeraltet && info.status !== 'laeuft' && this.statusNachricht) return;
        this.statusVeraltet = false;

        const inhalt = this.statusInhalt();
        if (!this.statusNachricht && this.daten.statusNachricht) {
            this.statusNachricht = await kanal.messages.fetch(this.daten.statusNachricht).catch(() => null);
        }
        if (this.statusNachricht) {
            try {
                await this.statusNachricht.edit(inhalt);
                return;
            } catch {
                this.statusNachricht = null;
            }
        }
        this.statusNachricht = await kanal.send(inhalt);
        this.daten.statusNachricht = this.statusNachricht.id;
        writeJson(this.datei, this.daten);
    }

    // ───────────────────────── Warnungen ─────────────────────────

    private async warnungSenden(w: Warnung): Promise<void> {
        const kanal = this.kanaele.warnungen;
        if (!kanal) return;
        const embed = new EmbedBuilder()
            .setTitle(`${w.gestoppt ? '🛑' : '⚠️'} ${w.titel}`)
            .setDescription(`${w.text}${w.gestoppt ? '\n\n**Der Bot wurde gestoppt.** Mit `/bot start` geht es weiter.' : ''}`)
            .setColor(w.gestoppt ? FARBE.rot : FARBE.gelb)
            .setTimestamp(new Date(this.clock.now()));
        const files: InstanceType<typeof AttachmentBuilder>[] = [];
        if (w.screenshot) {
            files.push(new AttachmentBuilder(w.screenshot, { name: 'screenshot.png' }));
            embed.setImage('attachment://screenshot.png');
        }
        await kanal.send({ content: `<@${this.opt.ownerId}>`, embeds: [embed], files });
    }

    // ───────────────────────── Chat-Erwähnungen ─────────────────────────

    private async erwaehnungSenden(m: ChatNachricht): Promise<void> {
        const kanal = this.kanaele.chat;
        if (!kanal) return;
        const id = String(this.naechsteId++);
        this.erwaehnungen.set(id, m);
        // Nach einer Stunde verfällt die Antwortmöglichkeit
        setTimeout(() => this.erwaehnungen.delete(id), 3600000).unref();

        const embed = new EmbedBuilder()
            .setTitle(`💬 Erwähnung im ${KANAL_TEXT[m.kanal] ?? m.kanal}-Chat`)
            .setDescription(`**${m.von}:** ${m.text}`.slice(0, 4000))
            .setColor(FARBE.blau)
            .setTimestamp(new Date(m.am));

        const knoepfe = this.config
            .get()
            .chat.vorlagen.slice(0, 3)
            .map((v, i) =>
                new ButtonBuilder()
                    .setCustomId(`chat:v:${i}:${id}`)
                    .setLabel(v.slice(0, 80))
                    .setStyle(ButtonStyle.Secondary),
            );
        knoepfe.push(new ButtonBuilder().setCustomId(`chat:e:${id}`).setLabel('Selbst schreiben').setEmoji('✏️').setStyle(ButtonStyle.Primary));
        await kanal.send({ content: `<@${this.opt.ownerId}>`, embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(...knoepfe)] });
    }

    private async antwortSenden(i: any, id: string, text: string): Promise<void> {
        const m = this.erwaehnungen.get(id);
        if (!m) {
            await i.followUp({ content: 'Diese Erwähnung ist zu alt, Antworten geht nicht mehr.', flags: EPHEMERAL });
            return;
        }
        const embed = EmbedBuilder.from(i.message.embeds[0]).setFooter({ text: `⏳ Wird gesendet: ${text}`.slice(0, 2000) });
        await i.message.edit({ embeds: [embed], components: [] });
        try {
            await this.engine.chatAntworten(m.kanal, text, m.von);
            this.erwaehnungen.delete(id);
            await i.message.edit({ embeds: [embed.setFooter({ text: `✅ Gesendet: ${text}`.slice(0, 2000) }).setColor(FARBE.gruen)] });
        } catch (err) {
            await i.message.edit({ embeds: [embed.setFooter({ text: `❌ Nicht gesendet: ${err instanceof Error ? err.message : err}`.slice(0, 2000) }).setColor(FARBE.rot)] });
        }
    }

    // ───────────────────────── Zeitgesteuert ─────────────────────────

    private async jedeMinute(): Promise<void> {
        const z = this.config.get().zusammenfassung;
        if (!z.aktiv || !this.kanaele.statistik) return;
        const jetzt = ortszeit(this.clock.now());
        const heute = new Date(this.clock.now()).toLocaleDateString('sv-SE', { timeZone: 'Europe/Zurich' });
        if (jetzt.minuten < zeitInMinuten(z.uhrzeit) || this.daten.letzteZusammenfassung === heute) return;
        this.daten.letzteZusammenfassung = heute;
        writeJson(this.datei, this.daten);
        const a = this.statistik.auswerten('heute');
        await this.kanaele.statistik.send({ embeds: [statistikEmbed(a, `📊 Tageszusammenfassung ${new Date(this.clock.now()).toLocaleDateString('de-CH')}`)] });
    }

    // ───────────────────────── Interaktionen ─────────────────────────

    private async interaktion(i: any): Promise<void> {
        try {
            if (i.user.id !== this.opt.ownerId) {
                if (i.isRepliable()) await i.reply({ content: 'Dieser Bot gehört jemand anderem.', flags: EPHEMERAL });
                return;
            }
            if (i.isChatInputCommand()) await this.befehl(i);
            else if (i.isButton()) await this.knopf(i);
            else if (i.isStringSelectMenu()) await this.auswahl(i);
            else if (i.isModalSubmit()) await this.formular(i);
        } catch (err) {
            const text = `❌ ${err instanceof Error ? err.message : String(err)}`;
            log.warn('Interaktion fehlgeschlagen', err);
            try {
                if (i.deferred || i.replied) await i.followUp({ content: text, flags: EPHEMERAL });
                else await i.reply({ content: text, flags: EPHEMERAL });
            } catch {
                /* Interaktion abgelaufen */
            }
        }
    }

    private async befehl(i: any): Promise<void> {
        const sub = i.options.getSubcommand(false);
        switch (i.commandName) {
            case 'bot':
                return this.botBefehl(i, sub);
            case 'einstellungen':
                return i.reply({ content: 'Was möchtest du einstellen?', components: [kategorieMenue()], flags: EPHEMERAL });
            case 'plan':
                return this.planBefehl(i, sub);
            case 'statistik': {
                const zeitraum = (i.options.getString('zeitraum') ?? 'heute') as Zeitraum;
                return i.reply({ embeds: [statistikEmbed(this.statistik.auswerten(zeitraum))], flags: EPHEMERAL });
            }
            case 'profil':
                return this.profilBefehl(i, sub);
        }
    }

    private async botBefehl(i: any, sub: string): Promise<void> {
        switch (sub) {
            case 'start': {
                await i.deferReply({ flags: EPHEMERAL });
                const gate = i.options.getString('gate') as GateTyp | null;
                await this.engine.starten(gate ?? undefined);
                const info = this.engine.info();
                await i.editReply(`▶️ Gestartet${gate ? ` (${gateName(gate)}-Gate)` : ''}. ${info.trockenlauf ? '🧪 Trockenlauf ist an.' : ''}`);
                return;
            }
            case 'stop':
                await this.engine.stoppen('Gestoppt per Befehl');
                return i.reply({ content: '⏹️ Gestoppt.', flags: EPHEMERAL });
            case 'pause':
                this.engine.pausieren('Pausiert per Befehl');
                return i.reply({ content: '⏸️ Pausiert. Mit `/bot start` geht es weiter.', flags: EPHEMERAL });
            case 'status': {
                const inhalt = this.statusInhalt();
                const a = this.limits.ausgabenHeute();
                const l = this.config.get().limits.uridiumProTag;
                const limits = new EmbedBuilder()
                    .setTitle('Uridium-Limits heute')
                    .setColor(FARBE.grau)
                    .setDescription(
                        [
                            `Gates freiklicken: ${zahl(a.gates)} / ${zahl(l.gates)}`,
                            `Booster: ${zahl(a.booster)} / ${zahl(l.booster)}`,
                            `Leben: ${zahl(a.leben)} / ${zahl(l.leben)}`,
                            `Tode letzte Stunde: ${this.limits.todeLetzteStunde()}`,
                        ].join('\n'),
                    );
                return i.reply({ ...inhalt, embeds: [...inhalt.embeds, limits], flags: EPHEMERAL });
            }
            case 'screenshot':
                return this.screenshotSenden(i);
            case 'trockenlauf': {
                const an = i.options.getBoolean('an', true);
                this.config.setzen('allgemein.trockenlauf', an);
                const laeuft = this.engine.info().status !== 'gestoppt';
                this.statusVeraltet = true;
                return i.reply({
                    content: `${an ? '🧪 Trockenlauf an' : '⚔️ Trockenlauf aus'}.${laeuft ? ' Wirkt nach `/bot stop` und erneutem Start.' : ''}`,
                    flags: EPHEMERAL,
                });
            }
        }
    }

    private async screenshotSenden(i: any): Promise<void> {
        await i.deferReply({ flags: EPHEMERAL });
        const bild = await this.engine.screenshot();
        if (!bild) {
            await i.editReply('Kein Screenshot möglich (nicht verbunden oder Simulation).');
            return;
        }
        await i.editReply({ files: [new AttachmentBuilder(bild, { name: 'screenshot.png' })] });
    }

    private async planBefehl(i: any, sub: string): Promise<void> {
        const c = this.config.get();
        switch (sub) {
            case 'anzeigen': {
                const aktiv = this.zeitplan.aktuellesGate();
                const zeilen = c.zeitplan.length ? c.zeitplan.map(eintragText) : ['Noch keine Zeitfenster. Mit `/plan hinzufuegen` anlegen.'];
                const embed = new EmbedBuilder()
                    .setTitle('🗓️ Zeitplan')
                    .setColor(FARBE.blau)
                    .setDescription(zeilen.join('\n'))
                    .addFields(
                        { name: 'Modus', value: c.allgemein.modus === 'zeitplan' ? 'Zeitplan' : 'Manuell (Zeitplan wird ignoriert)', inline: true },
                        { name: 'Jetzt', value: aktiv ? `${gateName(aktiv.gate)} (${aktiv.eintrag.id})` : 'kein Zeitfenster', inline: true },
                    );
                return i.reply({ embeds: [embed], flags: EPHEMERAL });
            }
            case 'hinzufuegen': {
                const e = this.zeitplan.hinzufuegen({
                    tage: tageLesen(i.options.getString('tage', true)),
                    von: i.options.getString('von', true).trim().padStart(5, '0'),
                    bis: i.options.getString('bis', true).trim().padStart(5, '0'),
                    gate: i.options.getString('gate', true) as GateTyp,
                });
                const hinweis = c.allgemein.modus !== 'zeitplan' ? '\nHinweis: Der Modus ist noch „manuell“. Mit `/plan modus zeitplan` umstellen.' : '';
                return i.reply({ content: `✅ Hinzugefügt: ${eintragText(e)}${hinweis}`, flags: EPHEMERAL });
            }
            case 'entfernen': {
                const ok = this.zeitplan.entfernen(i.options.getString('id', true).trim());
                return i.reply({ content: ok ? '🗑️ Entfernt.' : 'Diese ID gibt es nicht.', flags: EPHEMERAL });
            }
            case 'modus': {
                const modus = i.options.getString('modus', true);
                this.config.setzen('allgemein.modus', modus);
                return i.reply({ content: `Modus: **${modus === 'zeitplan' ? 'Zeitplan' : 'Manuell'}**`, flags: EPHEMERAL });
            }
        }
    }

    private async profilBefehl(i: any, sub: string): Promise<void> {
        switch (sub) {
            case 'vergleich': {
                const u = this.profil.uebersicht();
                const zeilen = u.length
                    ? u.slice(0, 25).map((x) => `**${x.was}:** Median ${zahl(x.median)} (10–90 %: ${zahl(x.p10)}–${zahl(x.p90)}) · ${x.anzahl} Werte`)
                    : ['Noch keine Messwerte. Starte eine Aufnahme mit `/profil aufnahme-start` und spiel ein Gate selbst.'];
                const embed = new EmbedBuilder()
                    .setTitle('🧬 Spielprofil')
                    .setColor(FARBE.blau)
                    .setDescription(zeilen.join('\n').slice(0, 4000))
                    .setFooter({ text: `${this.profil.anzahlAufnahmen} Aufnahmen · Zeiten in ms, Abstände in Spiel-Einheiten` });
                return i.reply({ embeds: [embed], flags: EPHEMERAL });
            }
            case 'aufnahme-start':
                if (this.engine.info().status === 'laeuft') {
                    return i.reply({ content: 'Erst `/bot stop` – bei der Aufnahme spielst du selbst.', flags: EPHEMERAL });
                }
                this.profil.aufnahmeStarten();
                return i.reply({
                    content: '⏺️ Aufnahme läuft. Spiel jetzt ein Gate ganz normal. Danach `/profil aufnahme-stopp`.\n*Die Messung selbst kommt mit dem echten Spiel-Client.*',
                    flags: EPHEMERAL,
                });
            case 'aufnahme-stopp':
                this.profil.aufnahmeStoppen();
                return i.reply({ content: '💾 Aufnahme gespeichert.', flags: EPHEMERAL });
        }
    }

    private async knopf(i: any): Promise<void> {
        const id: string = i.customId;

        if (id.startsWith('st:')) {
            const was = id.slice(3);
            if (was === 'screenshot') return this.screenshotSenden(i);
            await i.deferUpdate();
            if (was === 'start') await this.engine.starten();
            if (was === 'pause') this.engine.pausieren('Pausiert per Knopf');
            if (was === 'stop') await this.engine.stoppen('Gestoppt per Knopf');
            this.statusVeraltet = true;
            await this.statusAktualisieren();
            return;
        }

        if (id.startsWith('chat:v:')) {
            const [, , index, mid] = id.split(':');
            const text = this.config.get().chat.vorlagen[Number(index)];
            await i.deferUpdate();
            return this.antwortSenden(i, mid, text);
        }

        if (id.startsWith('chat:e:')) {
            const mid = id.split(':')[2];
            const m = this.erwaehnungen.get(mid);
            const modal = new ModalBuilder()
                .setCustomId(`chatmodal:${mid}`)
                .setTitle(`Antwort an ${m?.von ?? 'Spieler'}`.slice(0, 45))
                .addComponents(
                    new ActionRowBuilder<TextInputBuilder>().addComponents(
                        new TextInputBuilder().setCustomId('text').setLabel('Nachricht').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(true),
                    ),
                );
            return i.showModal(modal);
        }

        if (id.startsWith('set:edit:')) {
            return i.showModal(kategorieFormular(this.config, id.slice('set:edit:'.length)));
        }
    }

    private async auswahl(i: any): Promise<void> {
        const id: string = i.customId;
        const wert: string = i.values[0];

        if (id === 'set:kat') {
            if (wert === 'munition') return i.update({ content: 'Munition für welches Gate?', embeds: [], components: [munitionGateMenue()] });
            return i.update({ content: '', ...kategorieAnsicht(this.config, wert) });
        }
        if (id === 'mun:gate') {
            return i.update({ content: '', ...munitionAnsicht(this.config, wert as GateTyp) });
        }
        if (id.startsWith('mun:welle:')) {
            const gate = id.split(':')[2] as GateTyp;
            return i.showModal(munitionFormular(this.config, gate, wert));
        }
        if (id.startsWith('mun:reset:')) {
            const gate = id.split(':')[2] as GateTyp;
            munitionZuruecksetzen(this.config, gate, wert);
            return i.update({ content: `Welle ${wert} nutzt wieder den Standard.`, ...munitionAnsicht(this.config, gate) });
        }
    }

    private async formular(i: any): Promise<void> {
        const id: string = i.customId;

        if (id.startsWith('chatmodal:')) {
            const mid = id.split(':')[1];
            const text = i.fields.getTextInputValue('text').trim();
            await i.deferUpdate();
            return this.antwortSenden(i, mid, text);
        }

        if (id.startsWith('setmodal:')) {
            const kat = id.slice('setmodal:'.length);
            kategorieSpeichern(this.config, kat, (n) => i.fields.getTextInputValue(`f${n}`));
            this.statusVeraltet = true;
            return i.update({ content: '✅ Gespeichert.', ...kategorieAnsicht(this.config, kat) });
        }

        if (id.startsWith('munmodal:')) {
            const [, gate, welle] = id.split(':');
            munitionSpeichern(this.config, gate as GateTyp, welle, (k) => i.fields.getTextInputValue(k) ?? '');
            return i.update({ content: '✅ Gespeichert.', ...munitionAnsicht(this.config, gate as GateTyp) });
        }
    }
}

