import { EmbedBuilder } from 'discord.js';
import type { BotStatus } from '../core/Bus';
import type { EngineStatus } from '../core/Engine';
import { GATE_TYPEN, GateTyp, prozent } from '../game/types';
import type { Auswertung } from '../stats/Statistik';

export const FARBE = {
    gruen: 0x2ecc71,
    gelb: 0xf1c40f,
    rot: 0xe74c3c,
    blau: 0x3498db,
    grau: 0x95a5a6,
};

export function zahl(n: number): string {
    return Math.round(n).toLocaleString('de-CH');
}

export function dauer(ms: number): string {
    const min = Math.floor(ms / 60000);
    const h = Math.floor(min / 60);
    return h > 0 ? `${h}:${String(min % 60).padStart(2, '0')} h` : `${min} min`;
}

export function gateName(g: GateTyp | null | undefined): string {
    return g ? `${g[0].toUpperCase()}${g.slice(1)}` : '–';
}

const STATUS_TEXT: Record<BotStatus, { icon: string; text: string; farbe: number }> = {
    laeuft: { icon: '🟢', text: 'Läuft', farbe: FARBE.gruen },
    pausiert: { icon: '⏸️', text: 'Pausiert', farbe: FARBE.gelb },
    gestoppt: { icon: '⏹️', text: 'Gestoppt', farbe: FARBE.grau },
    wartet_zeitplan: { icon: '🕒', text: 'Wartet auf Zeitplan', farbe: FARBE.blau },
    verbindet: { icon: '🔄', text: 'Verbindet', farbe: FARBE.blau },
    fehler: { icon: '🔴', text: 'Fehler', farbe: FARBE.rot },
};

const PHASE_TEXT: Record<string, string> = {
    bereit_machen: 'bereit',
    warten_reichweite: 'wartet auf Reichweite',
    verzoegerung: 'Verzögerung vor Durchflug',
    anflug: 'Durchflug',
    laeuft: 'löst gleich aus',
    cooldown: 'Cooldown',
};

export function statusEmbed(
    e: EngineStatus,
    heute: Auswertung,
    jetzt: number,
): EmbedBuilder {
    const s = STATUS_TEXT[e.status];
    const z = e.zustand;
    const r = e.runner;

    let titel = `${s.icon} ${s.text}`;
    if (r?.welle && z?.gate) titel = `${s.icon} ${gateName(z.gate)}-Gate · Welle ${r.welle.nummer}/10 (${r.welle.alien})`;
    else if (z?.gate) titel = `${s.icon} ${gateName(z.gate)}-Gate`;

    const zeilen: string[] = [];
    if (e.grund) zeilen.push(`*${e.grund}*`);
    if (z && (e.status === 'laeuft' || e.status === 'pausiert')) {
        const hp = prozent(z.schiff.hp, z.schiff.hpMax).toFixed(0);
        const schild = prozent(z.schiff.schild, z.schiff.schildMax).toFixed(0);
        let pet = 'kein PET';
        if (z.pet.vorhanden) {
            if (!z.pet.intakt) pet = 'zerstört';
            else if (z.pet.kamikazeLaeuft) pet = 'Kamikaze läuft';
            else if (z.pet.kamikazeBereitAb > jetzt) pet = `Cooldown ${Math.ceil((z.pet.kamikazeBereitAb - jetzt) / 1000)} s`;
            else pet = z.pet.gear ?? 'bereit';
        }
        zeilen.push(`HP ${hp} % · Schild ${schild} % · PET: ${pet}`);
        if (r) {
            const teile: string[] = [];
            if (r.reparieren) teile.push('🔧 repariert');
            if (r.welle && r.welle.taktik !== 'kampf') teile.push(`Kamikaze: ${PHASE_TEXT[r.kamikazePhase] ?? r.kamikazePhase} (${r.kamikazeAusgeloest}×)`);
            if (r.zielName) teile.push(`Ziel: ${r.zielName}`);
            if (z.leben !== null) teile.push(`Leben: ${z.leben}`);
            if (teile.length) zeilen.push(teile.join(' · '));
        }
    }
    const gates = GATE_TYPEN.reduce((n, g) => n + heute.gates[g].geschafft, 0);
    const bilanz = heute.uridiumVerdient - heute.uridiumAusgegeben;
    zeilen.push(`Heute: ${gates} Gates · ${bilanz >= 0 ? '+' : ''}${zahl(bilanz)} Uri · Laufzeit ${dauer(heute.laufzeitMs)}`);
    if (e.trockenlauf) zeilen.push('🧪 **Trockenlauf** – der Bot handelt nicht selbst');

    return new EmbedBuilder()
        .setTitle(titel)
        .setDescription(zeilen.join('\n'))
        .setColor(s.farbe)
        .setFooter({ text: `${e.client} · aktualisiert` })
        .setTimestamp(new Date(jetzt));
}

const ZEITRAUM_TEXT: Record<string, string> = {
    heute: 'Heute',
    woche: 'Diese Woche',
    monat: 'Dieser Monat',
    gesamt: 'Gesamt',
};

export function statistikEmbed(a: Auswertung, titel?: string): EmbedBuilder {
    const gates = GATE_TYPEN.map((g) => `**${gateName(g)}:** ${a.gates[g].geschafft} geschafft${a.gates[g].gespielt > a.gates[g].geschafft ? ` (${a.gates[g].gespielt - a.gates[g].geschafft} abgebrochen)` : ''}`).join('\n');
    const bilanz = a.uridiumVerdient - a.uridiumAusgegeben;
    return new EmbedBuilder()
        .setTitle(titel ?? `📊 Statistik · ${ZEITRAUM_TEXT[a.zeitraum]}`)
        .setColor(FARBE.blau)
        .addFields(
            { name: 'Gates', value: gates || '–', inline: false },
            { name: 'Uridium verdient', value: zahl(a.uridiumVerdient), inline: true },
            { name: 'Uridium ausgegeben', value: zahl(a.uridiumAusgegeben), inline: true },
            { name: 'Bilanz', value: `${bilanz >= 0 ? '+' : ''}${zahl(bilanz)}`, inline: true },
            { name: 'Ehre', value: zahl(a.ehre), inline: true },
            { name: 'EP', value: zahl(a.ep), inline: true },
            { name: 'Tode', value: zahl(a.tode), inline: true },
            { name: 'Laufzeit', value: dauer(a.laufzeitMs), inline: true },
            { name: 'Ø pro Gate', value: a.durchschnittGateMs ? dauer(a.durchschnittGateMs) : '–', inline: true },
        );
}
