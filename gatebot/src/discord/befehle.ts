import { SlashCommandBuilder } from 'discord.js';

const gateWahl = [
    { name: 'Alpha', value: 'alpha' },
    { name: 'Beta', value: 'beta' },
    { name: 'Gamma', value: 'gamma' },
];

/** Alle Slash-Befehle. Absichtlich wenige, alles Weitere über Menüs. */
export function befehlsDefinitionen() {
    return [
        new SlashCommandBuilder()
            .setName('bot')
            .setDescription('Bot steuern')
            .addSubcommand((s) =>
                s
                    .setName('start')
                    .setDescription('Bot starten oder fortsetzen')
                    .addStringOption((o) => o.setName('gate').setDescription('Gate (sonst aus Einstellungen/Zeitplan)').addChoices(...gateWahl)),
            )
            .addSubcommand((s) => s.setName('stop').setDescription('Bot stoppen'))
            .addSubcommand((s) => s.setName('pause').setDescription('Bot pausieren'))
            .addSubcommand((s) => s.setName('status').setDescription('Status anzeigen'))
            .addSubcommand((s) => s.setName('screenshot').setDescription('Screenshot vom Spiel'))
            .addSubcommand((s) =>
                s
                    .setName('trockenlauf')
                    .setDescription('Trockenlauf an/aus (wirkt beim nächsten Start)')
                    .addBooleanOption((o) => o.setName('an').setDescription('an = Bot handelt nicht selbst').setRequired(true)),
            ),
        new SlashCommandBuilder().setName('einstellungen').setDescription('Einstellungen ansehen und ändern'),
        new SlashCommandBuilder()
            .setName('plan')
            .setDescription('Zeitplan')
            .addSubcommand((s) => s.setName('anzeigen').setDescription('Zeitplan anzeigen'))
            .addSubcommand((s) =>
                s
                    .setName('hinzufuegen')
                    .setDescription('Zeitfenster hinzufügen')
                    .addStringOption((o) => o.setName('tage').setDescription('z. B. mo-fr, sa,so, täglich').setRequired(true))
                    .addStringOption((o) => o.setName('von').setDescription('HH:MM').setRequired(true))
                    .addStringOption((o) => o.setName('bis').setDescription('HH:MM').setRequired(true))
                    .addStringOption((o) => o.setName('gate').setDescription('Gate').setRequired(true).addChoices(...gateWahl)),
            )
            .addSubcommand((s) =>
                s
                    .setName('entfernen')
                    .setDescription('Zeitfenster entfernen')
                    .addStringOption((o) => o.setName('id').setDescription('z. B. p1').setRequired(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName('modus')
                    .setDescription('Zeitplan nutzen oder manuell spielen')
                    .addStringOption((o) =>
                        o
                            .setName('modus')
                            .setDescription('Modus')
                            .setRequired(true)
                            .addChoices({ name: 'Zeitplan', value: 'zeitplan' }, { name: 'Manuell', value: 'manuell' }),
                    ),
            ),
        new SlashCommandBuilder()
            .setName('statistik')
            .setDescription('Statistik anzeigen')
            .addStringOption((o) =>
                o
                    .setName('zeitraum')
                    .setDescription('Zeitraum')
                    .addChoices(
                        { name: 'Heute', value: 'heute' },
                        { name: 'Woche', value: 'woche' },
                        { name: 'Monat', value: 'monat' },
                        { name: 'Gesamt', value: 'gesamt' },
                    ),
            ),
        new SlashCommandBuilder()
            .setName('profil')
            .setDescription('Spielprofil (wie du spielst)')
            .addSubcommand((s) => s.setName('vergleich').setDescription('Messwerte deines Profils anzeigen'))
            .addSubcommand((s) => s.setName('aufnahme-start').setDescription('Aufnahme starten – du spielst selbst, der Bot misst'))
            .addSubcommand((s) => s.setName('aufnahme-stopp').setDescription('Aufnahme beenden und speichern')),
    ].map((b) => b.toJSON());
}
