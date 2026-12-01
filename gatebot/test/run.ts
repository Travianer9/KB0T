/**
 * Tests ohne echtes Spiel und ohne Discord.
 * Start: pnpm test
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ConfigStore, pruefen } from '../src/config/ConfigStore';
import { standardConfig } from '../src/config/schema';
import { SimGame } from '../src/game/SimGame';
import { GateTyp, prozent } from '../src/game/types';
import { GateRunner } from '../src/logic/GateRunner';
import { MunitionsWahl } from '../src/logic/munition';
import { alienName, welleBestimmen } from '../src/logic/wellen';
import { zielWaehlen } from '../src/logic/zielwahl';
import { Profil } from '../src/profile/Profil';
import { eintragAktiv, tageLesen } from '../src/schedule/Zeitplan';
import { ManualClock } from '../src/util/clock';
import { logger } from '../src/util/log';

let ok = 0;
let fehler = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
    try {
        await fn();
        ok++;
        console.log(`  ✓ ${name}`);
    } catch (err) {
        fehler++;
        console.log(`  ✗ ${name}\n    ${err instanceof Error ? err.message : err}`);
    }
}

function tempDir(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'gatebot-test-'));
}

const stumm = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

async function gateSimulieren(gate: GateTyp, maxMinuten = 90) {
    const dir = tempDir();
    const clock = new ManualClock(1_700_000_000_000);
    const config = new ConfigStore(dir);
    config.setzen('pausen.zwischenWellenMs', [500, 1000]);
    const profil = new Profil(dir);
    const sim = new SimGame(clock);
    await sim.verbinden();
    await sim.gateBetreten(gate);

    const unbekannt: string[] = [];
    const runner = new GateRunner(gate, sim, config, profil, clock, stumm as ReturnType<typeof logger>, {
        unbekannt: (n) => unbekannt.push(...n),
    });

    const proWelle: Record<number, { schiffSchiesst: number; kamikaze: number; minHp: number; munition: Set<string> }> = {};
    let tode = 0;
    let reparaturen = 0;
    let warReparatur = false;
    let kamikazeVorher = 0;

    for (let t = 0; t < maxMinuten * 60 * 10; t++) {
        clock.advance(100);
        sim.schritt();
        const z = sim.intern;
        if (z.gateFertig) break;
        if (z.tot) {
            tode++;
            runner.zuruecksetzen();
            clock.advance(5000);
            await sim.schiffReparieren();
            continue;
        }
        await runner.tick(z);
        const st = runner.status();
        if (st.welle) {
            const w = (proWelle[st.welle.nummer] ??= { schiffSchiesst: 0, kamikaze: 0, minHp: 100, munition: new Set() });
            if (z.schiff.greiftAn && z.schiff.zielId !== null) w.schiffSchiesst++;
            if (st.kamikazeAusgeloest > kamikazeVorher || st.kamikazeAusgeloest < kamikazeVorher) {
                if (st.kamikazeAusgeloest > kamikazeVorher) w.kamikaze++;
            }
            kamikazeVorher = st.kamikazeAusgeloest;
            w.minHp = Math.min(w.minHp, prozent(z.schiff.hp, z.schiff.hpMax));
            if (z.schiff.greiftAn && z.schiff.munition) w.munition.add(z.schiff.munition);
        }
        if (st.reparieren && !warReparatur) reparaturen++;
        warReparatur = st.reparieren;
    }
    return { fertig: sim.intern.gateFertig, proWelle, tode, reparaturen, unbekannt, aufrufe: sim.aufrufe, minuten: (clock.now() - 1_700_000_000_000) / 60000 };
}

async function main(): Promise<void> {
    console.log('Einheiten');

    await test('NPC-Namen werden erkannt, Sibelonit nicht als Sibelon', () => {
        assert.equal(alienName('-=[ Sibelonit ]=-'), 'Sibelonit');
        assert.equal(alienName('-=[ Sibelon ]=-'), 'Sibelon');
        assert.equal(alienName('..::{ Boss Mordon }::..'), 'Mordon');
        assert.equal(alienName('Kristallon'), 'Kristallon');
        assert.equal(alienName('Kristallin'), 'Kristallin');
        assert.equal(alienName('Cubikon'), null);
    });

    await test('Mordons in Beta/Gamma: 2× Kamikaze, Alpha 1×', () => {
        const npc = [{ id: 1, name: 'Mordon', x: 0, y: 0, hp: 1, hpMax: 1, schild: 0, schildMax: 0 }];
        assert.equal(welleBestimmen('alpha', 3, npc).info?.kamikazeAnzahl, 1);
        assert.equal(welleBestimmen('beta', 3, npc).info?.kamikazeAnzahl, 2);
        assert.equal(welleBestimmen('gamma', null, npc).info?.kamikazeAnzahl, 2);
        assert.equal(welleBestimmen('gamma', null, npc).info?.taktik, 'kamikaze_stehen');
    });

    await test('Unbekannte NPCs werden gemeldet', () => {
        const r = welleBestimmen('alpha', 1, [{ id: 1, name: 'Cubikon', x: 0, y: 0, hp: 1, hpMax: 1, schild: 0, schildMax: 0 }]);
        assert.deepEqual(r.unbekannt, ['Cubikon']);
    });

    await test('Ziel kommt immer aus den 5 nächsten', () => {
        const npcs = Array.from({ length: 20 }, (_, i) => ({ id: i, name: 'Streuner', x: i * 100, y: 0, hp: 1, hpMax: 1, schild: 0, schildMax: 0 }));
        const gesehen = new Set<number>();
        for (let i = 0; i < 500; i++) gesehen.add(zielWaehlen({ x: 0, y: 0 }, npcs, 5)!.id);
        assert.deepEqual([...gesehen].sort((a, b) => a - b), [0, 1, 2, 3, 4]);
    });

    await test('Munition: SAB bis Schild unter 0–5 %, dann gewählte, bei Aufladen zurück', () => {
        const regel = standardConfig().munition.gamma.standard;
        const m = new MunitionsWahl();
        const npc = { id: 7, name: 'x', x: 0, y: 0, hp: 100, hpMax: 100, schild: 100, schildMax: 100 };
        assert.equal(m.gewuenscht(npc, regel).munition, 'SAB-50');
        const grenze = m.aktuelleGrenze;
        assert.ok(grenze >= 0 && grenze <= 5, `Grenze ${grenze}`);
        npc.schild = grenze + 1;
        assert.equal(m.gewuenscht(npc, regel).munition, 'SAB-50');
        npc.schild = Math.max(0, grenze - 0.01);
        assert.equal(m.gewuenscht(npc, regel).munition, 'UCB-100');
        npc.schild = grenze + 5;
        assert.equal(m.gewuenscht(npc, regel).munition, 'UCB-100', 'kein Hin und Her bei kleinem Aufladen');
        npc.schild = grenze + 20;
        assert.equal(m.gewuenscht(npc, regel).munition, 'SAB-50');
    });

    await test('Config-Prüfung lehnt Unsinn ab', () => {
        const c = standardConfig();
        c.reparieren.startProzent = [50, 30];
        assert.throws(() => pruefen(c));
        const d = standardConfig();
        d.chat.vorlagen = ['a', 'b', 'c', 'd'];
        assert.throws(() => pruefen(d));
        pruefen(standardConfig());
    });

    await test('Config-Werte pro Welle überschreiben das Gate', () => {
        const store = new ConfigStore(tempDir());
        store.setzen('munition.gamma.wellen.5', { danach: 'RSB-75' });
        assert.equal(store.munition('gamma', 5).danach, 'RSB-75');
        assert.equal(store.munition('gamma', 5).start, 'SAB-50');
        assert.equal(store.munition('gamma', 6).danach, 'UCB-100');
    });

    await test('Zeitplan: Tage lesen', () => {
        assert.deepEqual(tageLesen('mo-fr'), [1, 2, 3, 4, 5]);
        assert.deepEqual(tageLesen('sa,so'), [6, 7]);
        assert.deepEqual(tageLesen('fr-mo'), [1, 5, 6, 7]);
        assert.deepEqual(tageLesen('täglich'), [1, 2, 3, 4, 5, 6, 7]);
    });

    await test('Zeitplan: Zeitfenster, auch über Mitternacht', () => {
        // 2026-11-27 ist ein Freitag; 12:00 UTC = 13:00 in Zürich
        const fr13 = Date.UTC(2026, 10, 27, 12, 0);
        assert.equal(eintragAktiv({ id: 'a', tage: [5], von: '12:30', bis: '14:00', gate: 'alpha' }, fr13), true);
        assert.equal(eintragAktiv({ id: 'a', tage: [5], von: '12:30', bis: '14:00', gate: 'alpha' }, fr13, 40), false);
        assert.equal(eintragAktiv({ id: 'a', tage: [4], von: '12:30', bis: '14:00', gate: 'alpha' }, fr13), false);
        const sa01 = Date.UTC(2026, 10, 28, 0, 30); // Sa 01:30 Zürich
        assert.equal(eintragAktiv({ id: 'b', tage: [5], von: '22:00', bis: '02:00', gate: 'alpha' }, sa01), true);
    });

    console.log('\nSimulierte Gates (dauert ein paar Sekunden)');

    for (const gate of ['alpha', 'beta', 'gamma'] as GateTyp[]) {
        const r = await gateSimulieren(gate);
        const zeile = Object.entries(r.proWelle)
            .map(([w, d]) => `W${w}: Kamikaze ${d.kamikaze}, Schüsse ${d.schiffSchiesst > 0 ? 'ja' : 'nein'}, min HP ${d.minHp.toFixed(0)} %`)
            .join('\n      ');
        console.log(`    ${gate}: ${r.fertig ? 'geschafft' : 'NICHT geschafft'} in ${r.minuten.toFixed(0)} min, ${r.tode} Tode, ${r.reparaturen} Reparaturen\n      ${zeile}`);

        await test(`${gate}: Gate wird geschafft`, () => assert.ok(r.fertig));
        await test(`${gate}: keine unbekannten NPCs`, () => assert.equal(r.unbekannt.length, 0));
        await test(`${gate}: Wellen 1–4 mit Kamikaze`, () => {
            for (const w of [1, 2, 3, 4]) assert.ok((r.proWelle[w]?.kamikaze ?? 0) >= 1, `Welle ${w}`);
        });
        if (gate !== 'alpha') {
            await test(`${gate}: Mordons mindestens 2× Kamikaze`, () => assert.ok((r.proWelle[3]?.kamikaze ?? 0) >= 2));
        }
        await test(`${gate}: Kristallin und Sibelonit nur mit Kamikaze (Schiff schießt nie)`, () => {
            assert.equal(r.proWelle[6]?.schiffSchiesst ?? 0, 0, 'Kristallin');
            assert.equal(r.proWelle[8]?.schiffSchiesst ?? 0, 0, 'Sibelonit');
            assert.ok((r.proWelle[6]?.kamikaze ?? 0) >= 1 && (r.proWelle[8]?.kamikaze ?? 0) >= 1);
        });
        await test(`${gate}: Munitionswechsel SAB → UCB im Kampf`, () => {
            assert.ok((r.aufrufe['munition:SAB-50'] ?? 0) > 0 && (r.aufrufe['munition:UCB-100'] ?? 0) > 0);
        });
    }

    console.log(`\n${ok} bestanden, ${fehler} fehlgeschlagen`);
    process.exit(fehler > 0 ? 1 : 0);
}

void main();
