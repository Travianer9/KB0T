import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import type { ConfigStore } from '../config/ConfigStore';
import type { MunitionsRegel } from '../config/schema';
import { GATE_TYPEN, GateTyp } from '../game/types';
import { BEKANNTE_ALIENS } from '../logic/wellen';
import { FARBE, gateName } from './format';

/**
 * Einstellungen über Menüs statt langer Befehle:
 *   /einstellungen → Kategorie wählen → Werte sehen → „Ändern“ öffnet ein Formular
 * Bereiche schreibt man als "30-50", Ja/Nein als "ja"/"nein".
 */

type FeldTyp = 'bereich' | 'zahl' | 'bool' | 'text' | 'auswahl';

interface Feld {
    pfad: string;
    label: string;
    typ: FeldTyp;
    /** Anzeige-Faktor, z. B. 1000 für ms → s */
    faktor?: number;
    einheit?: string;
    optionen?: string[];
}

interface Kategorie {
    id: string;
    name: string;
    beschreibung: string;
    felder: Feld[]; // höchstens 5 (Discord-Formular)
}

export const KATEGORIEN: Kategorie[] = [
    {
        id: 'allgemein',
        name: 'Allgemein',
        beschreibung: 'Gate, Modus, Trockenlauf',
        felder: [
            { pfad: 'allgemein.gate', label: 'Gate (ohne Zeitplan)', typ: 'auswahl', optionen: GATE_TYPEN },
            { pfad: 'allgemein.modus', label: 'Modus', typ: 'auswahl', optionen: ['manuell', 'zeitplan'] },
            { pfad: 'allgemein.trockenlauf', label: 'Trockenlauf', typ: 'bool' },
            { pfad: 'allgemein.startVersatzMin', label: 'Start-Versatz Zeitplan', typ: 'bereich', einheit: 'min' },
        ],
    },
    {
        id: 'reparieren',
        name: 'Reparieren',
        beschreibung: 'Wann und wie lange repariert wird',
        felder: [
            { pfad: 'reparieren.startProzent', label: 'Reparieren ab (zufällig)', typ: 'bereich', einheit: '%' },
            { pfad: 'reparieren.fortsetzenProzent', label: 'Weiter ab', typ: 'zahl', einheit: '%' },
            { pfad: 'reparieren.notfallProzent', label: 'Notfall in Kamikaze-Wellen', typ: 'zahl', einheit: '%' },
            { pfad: 'reparieren.sicherheitsAbstand', label: 'Abstand zu NPCs', typ: 'zahl' },
        ],
    },
    {
        id: 'kampf',
        name: 'Kampf',
        beschreibung: 'Zielwahl, Klicktempo, Kreisen, Raketen',
        felder: [
            { pfad: 'kampf.zielAuswahlAnzahl', label: 'Ziel aus den N nächsten', typ: 'zahl' },
            { pfad: 'kampf.klickVerzoegerungMs', label: 'Klickverzögerung', typ: 'bereich', faktor: 1000, einheit: 's' },
            { pfad: 'kampf.kreisRadius', label: 'Kreisradius', typ: 'bereich' },
            { pfad: 'kampf.raketenIntervallMs', label: 'Raketen alle', typ: 'bereich', faktor: 1000, einheit: 's' },
        ],
    },
    {
        id: 'kamikaze',
        name: 'Kamikaze',
        beschreibung: 'Reichweite, Durchflug, PET',
        felder: [
            { pfad: 'kamikaze.reichweite', label: 'Reichweite (alle NPCs drin)', typ: 'zahl' },
            { pfad: 'kamikaze.durchflugVerzoegerungMs', label: 'Verzögerung vor Durchflug', typ: 'bereich', faktor: 1000, einheit: 's' },
            { pfad: 'kamikaze.fluchtAbstand', label: 'Abstand beim Wegfliegen', typ: 'zahl' },
            { pfad: 'kamikaze.passivInDurchflugWellen', label: 'PET passiv bei Kristallin/Sibelonit', typ: 'bool' },
        ],
    },
    {
        id: 'pausen',
        name: 'Pausen',
        beschreibung: 'Zwischen Wellen und nach dem Gate',
        felder: [
            { pfad: 'pausen.zwischenWellenMs', label: 'Zwischen Wellen', typ: 'bereich', faktor: 1000, einheit: 's' },
            { pfad: 'pausen.nachGateMs', label: 'Nach dem Gate', typ: 'bereich', faktor: 1000, einheit: 's' },
        ],
    },
    {
        id: 'gates',
        name: 'Gates freiklicken',
        beschreibung: 'Automatisch bauen und auf die Map stellen',
        felder: [
            { pfad: 'gatesBauen.aktiv', label: 'Aktiv', typ: 'bool' },
            { pfad: 'gatesBauen.modus', label: 'Modus', typ: 'auswahl', optionen: ['bisFertig', 'uridiumLimit'] },
            { pfad: 'gatesBauen.uridiumProGate', label: 'Max. Uridium pro Gate', typ: 'zahl' },
            { pfad: 'gatesBauen.extraEnergieZuerst', label: 'Extra-Energie zuerst', typ: 'bool' },
        ],
    },
    {
        id: 'booster',
        name: 'Booster',
        beschreibung: 'Automatisch nachkaufen',
        felder: [
            { pfad: 'booster.aktiv', label: 'Aktiv', typ: 'bool' },
            { pfad: 'booster.ep', label: 'EP-Booster', typ: 'bool' },
            { pfad: 'booster.ehre', label: 'Ehre-Booster', typ: 'bool' },
            { pfad: 'booster.schild', label: 'Schild-Booster', typ: 'bool' },
            { pfad: 'booster.schaden', label: 'Schaden-Booster', typ: 'bool' },
        ],
    },
    {
        id: 'skylab',
        name: 'Skylab & Laser',
        beschreibung: 'Promerium senden, Laser upgraden',
        felder: [
            { pfad: 'skylab.aktiv', label: 'Aktiv', typ: 'bool' },
            { pfad: 'skylab.promeriumSenden', label: 'Promerium senden', typ: 'bool' },
            { pfad: 'skylab.laserUpgrade', label: 'Laser upgraden', typ: 'bool' },
            { pfad: 'skylab.alleGates', label: 'Alle N Gates', typ: 'zahl' },
        ],
    },
    {
        id: 'uridium',
        name: 'Uridium-Limits',
        beschreibung: 'Höchstens so viel pro Tag',
        felder: [
            { pfad: 'limits.uridiumProTag.gates', label: 'Gates freiklicken', typ: 'zahl' },
            { pfad: 'limits.uridiumProTag.booster', label: 'Booster', typ: 'zahl' },
            { pfad: 'limits.uridiumProTag.leben', label: 'Leben', typ: 'zahl' },
        ],
    },
    {
        id: 'sicherheit',
        name: 'Sicherheit',
        beschreibung: 'Tode und Hänger',
        felder: [
            { pfad: 'limits.maxToedeProGate', label: 'Max. Tode pro Gate', typ: 'zahl' },
            { pfad: 'limits.maxToedeProStunde', label: 'Max. Tode pro Stunde', typ: 'zahl' },
            { pfad: 'limits.haengerMinuten', label: 'Hänger nach', typ: 'zahl', einheit: 'min' },
        ],
    },
    {
        id: 'chat',
        name: 'Chat',
        beschreibung: 'Antwort-Vorlagen und Verhalten',
        felder: [
            { pfad: 'chat.vorlagen.0', label: 'Vorlage 1', typ: 'text' },
            { pfad: 'chat.vorlagen.1', label: 'Vorlage 2', typ: 'text' },
            { pfad: 'chat.vorlagen.2', label: 'Vorlage 3', typ: 'text' },
            { pfad: 'chat.extraAbstand', label: 'Extra Abstand nach Erwähnung', typ: 'zahl' },
            { pfad: 'chat.tippZeichenProSekunde', label: 'Tippgeschwindigkeit', typ: 'bereich', einheit: 'Zeichen/s' },
        ],
    },
    {
        id: 'zusammenfassung',
        name: 'Tageszusammenfassung',
        beschreibung: 'Abends in #statistik',
        felder: [
            { pfad: 'zusammenfassung.aktiv', label: 'Aktiv', typ: 'bool' },
            { pfad: 'zusammenfassung.uhrzeit', label: 'Uhrzeit (HH:MM)', typ: 'text' },
        ],
    },
];

// ───────────────────────── Werte lesen und schreiben ─────────────────────────

function lesen(config: ConfigStore, f: Feld): unknown {
    const teile = f.pfad.split('.');
    // Vorlagen liegen in einem Array
    if (teile[0] === 'chat' && teile[1] === 'vorlagen') return config.get().chat.vorlagen[Number(teile[2])] ?? '';
    return config.lesen(f.pfad);
}

export function anzeigen(f: Feld, wert: unknown): string {
    const k = f.faktor ?? 1;
    const e = f.einheit ? ` ${f.einheit}` : '';
    const n = (x: number) => (x / k).toLocaleString('de-CH', { maximumFractionDigits: 2 });
    switch (f.typ) {
        case 'bereich': {
            const [a, b] = wert as [number, number];
            return `${n(a)}–${n(b)}${e}`;
        }
        case 'zahl':
            return `${n(wert as number)}${e}`;
        case 'bool':
            return wert ? 'ja' : 'nein';
        default:
            return String(wert ?? '') || '–';
    }
}

/** Wert für das Formular (zum Bearbeiten), z. B. "0.3-2" */
function formularWert(f: Feld, wert: unknown): string {
    const k = f.faktor ?? 1;
    switch (f.typ) {
        case 'bereich': {
            const [a, b] = wert as [number, number];
            return `${a / k}-${b / k}`;
        }
        case 'zahl':
            return String((wert as number) / k);
        case 'bool':
            return wert ? 'ja' : 'nein';
        default:
            return String(wert ?? '');
    }
}

function zahlLesen(text: string, f: Feld): number {
    const n = Number(text.trim().replace(',', '.').replace(/[’' ]/g, ''));
    if (!Number.isFinite(n)) throw new Error(`${f.label}: "${text}" ist keine Zahl`);
    return n * (f.faktor ?? 1);
}

export function eingabeLesen(f: Feld, text: string): unknown {
    const t = text.trim();
    switch (f.typ) {
        case 'bereich': {
            const teile = t.split(/\s*(?:-|–|bis)\s*/).filter(Boolean);
            if (teile.length === 1) {
                const v = zahlLesen(teile[0], f);
                return [v, v];
            }
            if (teile.length !== 2) throw new Error(`${f.label}: bitte als "von-bis" eingeben, z. B. 30-50`);
            return [zahlLesen(teile[0], f), zahlLesen(teile[1], f)];
        }
        case 'zahl':
            return zahlLesen(t, f);
        case 'bool': {
            const l = t.toLowerCase();
            if (['ja', 'j', 'an', 'true', '1', 'yes'].includes(l)) return true;
            if (['nein', 'n', 'aus', 'false', '0', 'no'].includes(l)) return false;
            throw new Error(`${f.label}: bitte "ja" oder "nein"`);
        }
        case 'auswahl': {
            const treffer = f.optionen!.find((o) => o.toLowerCase() === t.toLowerCase());
            if (!treffer) throw new Error(`${f.label}: erlaubt sind ${f.optionen!.join(', ')}`);
            return treffer;
        }
        default:
            return t;
    }
}

// ───────────────────────── Discord-Bausteine ─────────────────────────

export function kategorieMenue(): ActionRowBuilder<StringSelectMenuBuilder> {
    const menu = new StringSelectMenuBuilder()
        .setCustomId('set:kat')
        .setPlaceholder('Kategorie wählen …')
        .addOptions(
            ...KATEGORIEN.map((k) => ({ label: k.name, description: k.beschreibung, value: k.id })),
            { label: 'Munition & Raketen', description: 'Pro Gate und Welle', value: 'munition' },
        );
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

export function kategorieAnsicht(config: ConfigStore, id: string) {
    const k = KATEGORIEN.find((x) => x.id === id);
    if (!k) throw new Error('Unbekannte Kategorie');
    const embed = new EmbedBuilder()
        .setTitle(`⚙️ ${k.name}`)
        .setColor(FARBE.blau)
        .setDescription(k.felder.map((f) => `**${f.label}:** ${anzeigen(f, lesen(config, f))}`).join('\n'));
    const knopf = new ButtonBuilder().setCustomId(`set:edit:${k.id}`).setLabel('Ändern').setStyle(ButtonStyle.Primary);
    return { embeds: [embed], components: [kategorieMenue(), new ActionRowBuilder<ButtonBuilder>().addComponents(knopf)] };
}

export function kategorieFormular(config: ConfigStore, id: string): ModalBuilder {
    const k = KATEGORIEN.find((x) => x.id === id)!;
    const modal = new ModalBuilder().setCustomId(`setmodal:${k.id}`).setTitle(k.name.slice(0, 45));
    k.felder.forEach((f, i) => {
        let hinweis = f.label;
        if (f.typ === 'bereich') hinweis += ` (von-bis${f.einheit ? `, ${f.einheit}` : ''})`;
        else if (f.typ === 'bool') hinweis += ' (ja/nein)';
        else if (f.einheit) hinweis += ` (${f.einheit})`;
        const input = new TextInputBuilder()
            .setCustomId(`f${i}`)
            .setLabel(hinweis.slice(0, 45))
            .setStyle(TextInputStyle.Short)
            .setRequired(f.typ !== 'text')
            .setValue(formularWert(f, lesen(config, f)).slice(0, 100));
        if (f.typ === 'auswahl') input.setPlaceholder(f.optionen!.join(' / '));
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    });
    return modal;
}

/** Werte aus dem Formular übernehmen. Wirft mit verständlicher Meldung. */
export function kategorieSpeichern(config: ConfigStore, id: string, werte: (i: number) => string): void {
    const k = KATEGORIEN.find((x) => x.id === id)!;
    config.aktualisieren((c) => {
        const vorlagen = [...c.chat.vorlagen];
        k.felder.forEach((f, i) => {
            const wert = eingabeLesen(f, werte(i));
            const teile = f.pfad.split('.');
            if (teile[0] === 'chat' && teile[1] === 'vorlagen') {
                vorlagen[Number(teile[2])] = String(wert);
                return;
            }
            let ziel = c as unknown as Record<string, unknown>;
            for (const t of teile.slice(0, -1)) ziel = ziel[t] as Record<string, unknown>;
            ziel[teile[teile.length - 1]] = wert;
        });
        if (k.id === 'chat') c.chat.vorlagen = vorlagen.map((v) => (v ?? '').trim()).filter(Boolean).slice(0, 3);
    });
}

// ───────────────────────── Munition ─────────────────────────

const MUNITION_FELDER: { key: keyof MunitionsRegel; label: string }[] = [
    { key: 'start', label: 'Munition solange Schild (z. B. SAB-50)' },
    { key: 'danach', label: 'Munition ohne Schild (z. B. UCB-100)' },
    { key: 'wechselBei', label: 'Wechsel bei Schild % (von-bis)' },
    { key: 'raketeStart', label: 'Rakete solange Schild (leer = keine)' },
    { key: 'raketeDanach', label: 'Rakete ohne Schild (leer = keine)' },
];

export function munitionGateMenue(): ActionRowBuilder<StringSelectMenuBuilder> {
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId('mun:gate')
            .setPlaceholder('Gate wählen …')
            .addOptions(GATE_TYPEN.map((g) => ({ label: `${gateName(g)}-Gate`, value: g }))),
    );
}

export function munitionAnsicht(config: ConfigStore, gate: GateTyp) {
    const m = config.get().munition[gate];
    const zeile = (r: MunitionsRegel) =>
        `${r.start} → ${r.danach} bei ${r.wechselBei[0]}–${r.wechselBei[1]} %` +
        (r.raketeStart || r.raketeDanach ? ` · Raketen ${r.raketeStart || '–'} → ${r.raketeDanach || '–'}` : '');
    const zeilen = [`**Standard:** ${zeile(m.standard)}`];
    for (let w = 1; w <= 10; w++) {
        if (m.wellen[String(w)] && Object.keys(m.wellen[String(w)]).length) {
            zeilen.push(`**Welle ${w} (${BEKANNTE_ALIENS[w - 1]}):** ${zeile(config.munition(gate, w))}`);
        }
    }
    const embed = new EmbedBuilder()
        .setTitle(`🔫 Munition · ${gateName(gate)}-Gate`)
        .setColor(FARBE.blau)
        .setDescription(zeilen.join('\n'))
        .setFooter({ text: 'Wellen ohne eigenen Eintrag nutzen den Standard' });
    const wellen = new StringSelectMenuBuilder()
        .setCustomId(`mun:welle:${gate}`)
        .setPlaceholder('Standard oder Welle bearbeiten …')
        .addOptions(
            { label: 'Standard (alle Wellen)', value: 'standard' },
            ...BEKANNTE_ALIENS.map((a, i) => ({ label: `Welle ${i + 1} · ${a}`, value: String(i + 1) })),
        );
    const zuruecksetzen = new StringSelectMenuBuilder()
        .setCustomId(`mun:reset:${gate}`)
        .setPlaceholder('Welle auf Standard zurücksetzen …')
        .addOptions(BEKANNTE_ALIENS.map((a, i) => ({ label: `Welle ${i + 1} · ${a}`, value: String(i + 1) })));
    return {
        embeds: [embed],
        components: [
            munitionGateMenue(),
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(wellen),
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(zuruecksetzen),
        ],
    };
}

export function munitionFormular(config: ConfigStore, gate: GateTyp, welle: string): ModalBuilder {
    const regel = welle === 'standard' ? config.get().munition[gate].standard : config.munition(gate, Number(welle));
    const titel = welle === 'standard' ? `${gateName(gate)} · Standard` : `${gateName(gate)} · Welle ${welle}`;
    const modal = new ModalBuilder().setCustomId(`munmodal:${gate}:${welle}`).setTitle(titel);
    for (const f of MUNITION_FELDER) {
        const v = regel[f.key];
        modal.addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
                new TextInputBuilder()
                    .setCustomId(f.key)
                    .setLabel(f.label.slice(0, 45))
                    .setStyle(TextInputStyle.Short)
                    .setRequired(f.key === 'start' || f.key === 'danach' || f.key === 'wechselBei')
                    .setValue(Array.isArray(v) ? `${v[0]}-${v[1]}` : String(v ?? '')),
            ),
        );
    }
    return modal;
}

export function munitionSpeichern(config: ConfigStore, gate: GateTyp, welle: string, werte: (key: string) => string): void {
    const bereich = eingabeLesen({ pfad: '', label: 'Wechsel bei', typ: 'bereich' }, werte('wechselBei')) as [number, number];
    const regel: MunitionsRegel = {
        start: werte('start').trim().toUpperCase(),
        danach: werte('danach').trim().toUpperCase(),
        wechselBei: bereich,
        raketeStart: werte('raketeStart').trim().toUpperCase(),
        raketeDanach: werte('raketeDanach').trim().toUpperCase(),
    };
    config.aktualisieren((c) => {
        if (welle === 'standard') c.munition[gate].standard = regel;
        else c.munition[gate].wellen[welle] = regel;
    });
}

export function munitionZuruecksetzen(config: ConfigStore, gate: GateTyp, welle: string): void {
    config.aktualisieren((c) => {
        delete c.munition[gate].wellen[welle];
    });
}

export const EPHEMERAL = MessageFlags.Ephemeral;
