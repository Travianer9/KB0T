import type { GateTyp } from '../game/types';
import type { Range } from '../util/random';

/**
 * Alle Einstellungen des Bots.
 * Entfernungen sind in Spiel-Einheiten. Die Standardwerte sind Schätzungen
 * und werden nach der HAR-Aufnahme an Krypton angepasst.
 */

export interface MunitionsRegel {
    /** Munition, solange das NPC Schild hat */
    start: string;
    /** Munition, sobald das Schild unter der Wechselgrenze liegt */
    danach: string;
    /** Wechselgrenze in Prozent Schild, pro NPC zufällig im Bereich */
    wechselBei: Range;
    /** Rakete, solange das NPC Schild hat (leer = keine Rakete) */
    raketeStart: string;
    /** Rakete, sobald das Schild weg ist */
    raketeDanach: string;
}

export interface GateMunition {
    standard: MunitionsRegel;
    /** Abweichungen pro Welle, Schlüssel = Wellennummer "1" bis "10" */
    wellen: Record<string, Partial<MunitionsRegel>>;
}

export interface ZeitplanEintrag {
    id: string;
    /** 1 = Montag … 7 = Sonntag */
    tage: number[];
    von: string; // "08:00"
    bis: string; // "10:30"
    gate: GateTyp;
}

export interface Config {
    allgemein: {
        /** Bot liest nur mit und schreibt auf, was er tun würde */
        trockenlauf: boolean;
        /** Gate, wenn kein Zeitplan aktiv ist */
        gate: GateTyp;
        /** manuell = läuft bis /bot stop; zeitplan = nur zu den Zeiten im Plan */
        modus: 'manuell' | 'zeitplan';
        /** Zufälliger Versatz beim Start eines Zeitfensters in Minuten */
        startVersatzMin: Range;
    };
    kampf: {
        /** Aus so vielen nächsten NPCs wird zufällig eins gewählt */
        zielAuswahlAnzahl: number;
        /** Verzögerung für Klicks in ms */
        klickVerzoegerungMs: Range;
        /** Abstand beim Kreisen um das Ziel */
        kreisRadius: Range;
        /** Wie oft der Kreis-Punkt neu gesetzt wird (ms) */
        kreisIntervallMs: Range;
        /** Wie oft eine Rakete gefeuert wird (ms) */
        raketenIntervallMs: Range;
    };
    reparieren: {
        /** Reparatur beginnt, wenn HP oder Schild unter einem zufälligen Wert in diesem Bereich liegen */
        startProzent: Range;
        /** Angriff geht weiter, wenn HP und Schild über diesem Wert liegen */
        fortsetzenProzent: number;
        /** Mindestabstand zu allen NPCs beim Reparieren */
        sicherheitsAbstand: number;
        /** Nach so vielen ms ohne Treffer gilt das Schiff als sicher */
        ohneTrefferMs: number;
        /** In Wellen, in denen das Schiff steht (Kamikaze), nur bei Notfall reparieren */
        notfallProzent: number;
    };
    kamikaze: {
        /** Alle NPCs der Welle müssen in diesem Abstand sein, bevor ausgelöst wird */
        reichweite: number;
        /** Zusätzliche Wartezeit vor dem Durchflug bei Kristallin/Sibelonit (ms) */
        durchflugVerzoegerungMs: Range;
        /** Zeit vom Aktivieren bis zum Auslösen (ms), nur zur Planung */
        ausloeseZeitMs: Range;
        /** Abstand zur NPC-Gruppe beim Wegfliegen */
        fluchtAbstand: number;
        /** Höchstzeit, die auf "alle in Reichweite" gewartet wird (ms) */
        maxWarteMs: number;
        /** PET auch in Kristallin-/Sibelonit-Wellen während des Cooldowns auf passiv (greift an) stellen */
        passivInDurchflugWellen: boolean;
    };
    munition: Record<GateTyp, GateMunition>;
    pausen: {
        zwischenWellenMs: Range;
        nachGateMs: Range;
    };
    gatesBauen: {
        aktiv: boolean;
        modus: 'bisFertig' | 'uridiumLimit';
        /** Höchstens so viel Uridium pro Gate */
        uridiumProGate: number;
        extraEnergieZuerst: boolean;
    };
    booster: {
        aktiv: boolean;
        ep: boolean;
        ehre: boolean;
        schild: boolean;
        schaden: boolean;
    };
    skylab: {
        aktiv: boolean;
        promeriumSenden: boolean;
        laserUpgrade: boolean;
        /** Alle wie viele Gates geprüft wird */
        alleGates: number;
    };
    limits: {
        uridiumProTag: {
            gates: number;
            booster: number;
            leben: number;
        };
        maxToedeProGate: number;
        maxToedeProStunde: number;
        /** Minuten ohne Fortschritt, bis der Bot eingreift */
        haengerMinuten: number;
    };
    chat: {
        vorlagen: string[];
        /** Zusätzlicher Abstand zu NPCs nach einer Erwähnung */
        extraAbstand: number;
        /** So lange bleibt der extra Abstand (ms) */
        extraAbstandMs: number;
        /** Tippgeschwindigkeit in Zeichen pro Sekunde */
        tippZeichenProSekunde: Range;
    };
    zusammenfassung: {
        aktiv: boolean;
        uhrzeit: string; // "21:00"
    };
    zeitplan: ZeitplanEintrag[];
}

const standardMunition = (): GateMunition => ({
    standard: {
        start: 'SAB-50',
        danach: 'UCB-100',
        wechselBei: [0, 5],
        raketeStart: '',
        raketeDanach: 'PLT-2026',
    },
    wellen: {},
});

export function standardConfig(): Config {
    return {
        allgemein: {
            trockenlauf: true,
            gate: 'alpha',
            modus: 'manuell',
            startVersatzMin: [0, 10],
        },
        kampf: {
            zielAuswahlAnzahl: 5,
            klickVerzoegerungMs: [300, 2000],
            kreisRadius: [400, 550],
            kreisIntervallMs: [900, 1800],
            raketenIntervallMs: [3200, 6000],
        },
        reparieren: {
            startProzent: [30, 50],
            fortsetzenProzent: 100,
            sicherheitsAbstand: 1200,
            ohneTrefferMs: 4000,
            notfallProzent: 15,
        },
        kamikaze: {
            reichweite: 450,
            durchflugVerzoegerungMs: [1000, 15000],
            ausloeseZeitMs: [3000, 5000],
            fluchtAbstand: 900,
            maxWarteMs: 45000,
            passivInDurchflugWellen: false,
        },
        munition: {
            alpha: standardMunition(),
            beta: standardMunition(),
            gamma: standardMunition(),
        },
        pausen: {
            zwischenWellenMs: [2000, 8000],
            nachGateMs: [30000, 120000],
        },
        gatesBauen: {
            aktiv: false,
            modus: 'uridiumLimit',
            uridiumProGate: 50000,
            extraEnergieZuerst: true,
        },
        booster: {
            aktiv: false,
            ep: true,
            ehre: true,
            schild: false,
            schaden: true,
        },
        skylab: {
            aktiv: false,
            promeriumSenden: true,
            laserUpgrade: true,
            alleGates: 3,
        },
        limits: {
            uridiumProTag: {
                gates: 100000,
                booster: 20000,
                leben: 10000,
            },
            maxToedeProGate: 3,
            maxToedeProStunde: 4,
            haengerMinuten: 5,
        },
        chat: {
            vorlagen: ['Gleich da', 'Bin gerade beschäftigt', 'Später'],
            extraAbstand: 500,
            extraAbstandMs: 60000,
            tippZeichenProSekunde: [4, 7],
        },
        zusammenfassung: {
            aktiv: true,
            uhrzeit: '21:00',
        },
        zeitplan: [],
    };
}
