# Gate-Bot

Galaxy-Gate-Bot für Krypton Online, gesteuert über Discord.

## Stand

| Teil | Status |
|---|---|
| Discord-Steuerung, Live-Status, Chat-Antworten, Warnungen, Statistik | fertig |
| Gate-Logik (Kampf, Kamikaze, Reparieren, Munition, Pausen) | fertig, in der Simulation getestet |
| Sicherheit (Uridium-Limits, Todes-Limit, Hänger, Reconnect, Pause bei eigenem Login) | fertig |
| Zeitplan, Statistik, Spielprofil (Speicher und Auswertung) | fertig |
| **Anbindung an das echte Spiel** (`src/game/KryptonClient.ts`) | **fehlt – braucht die HAR-Aufnahme** |
| Messung für das Spielprofil | kommt mit dem echten Client |

Bis der echte Client fertig ist, läuft der Bot mit `GAME_MODE="sim"` gegen ein **simuliertes Gate**. So kannst du die ganze Discord-Steuerung schon ausprobieren.

## Einrichten

1. `.env.example` nach `.env` kopieren und ausfüllen (Discord-Token, Server-ID, deine Discord-ID).
2. Bot auf deinen privaten Server einladen: im Developer Portal unter OAuth2 → URL Generator die Scopes `bot` und `applications.commands`, als Rechte *Kanäle ansehen*, *Nachrichten senden*, *Links einbetten*, *Dateien anhängen* und *Kanäle verwalten* (nur zum Anlegen der Kanäle).
3. Installieren und bauen:
   ```bash
   pnpm install
   pnpm build
   pnpm test     # Tests und drei simulierte Gates
   pnpm start
   ```
4. Der Bot legt `#status`, `#chat`, `#warnungen` und `#statistik` an, falls sie fehlen.

Auf dem VPS als Dienst: `gatebot.service` nach `/etc/systemd/system/` kopieren, dann `systemctl enable --now gatebot`.

## Befehle

| Befehl | Was |
|---|---|
| `/bot start [gate]` · `stop` · `pause` · `status` · `screenshot` | Steuerung |
| `/bot trockenlauf an:true/false` | Bot liest nur mit, handelt nicht (wirkt beim nächsten Start) |
| `/einstellungen` | Alle Einstellungen über Menüs, inkl. Munition pro Gate und Welle |
| `/plan anzeigen` · `hinzufuegen` · `entfernen` · `modus` | Zeitplan |
| `/statistik [zeitraum]` | Gates, Uridium, Ehre, EP, Tode, Laufzeit |
| `/profil vergleich` · `aufnahme-start` · `aufnahme-stopp` | Spielprofil |

Standardmäßig ist der **Trockenlauf an**. In der Simulation zum Zuschauen: `/bot trockenlauf an:false`, dann `/bot start`.

## Aufbau

```
src/
  index.ts              Start, verbindet alles
  core/Engine.ts        Start/Stopp, Gate-Zyklus, Tod, Reconnect, Sicherheitsregeln, Chat
  logic/GateRunner.ts   Kampflogik im Gate
  logic/wellen.ts       Wellen und Taktik (Erkennung am NPC-Namen)
  logic/munition.ts     SAB → gewählte Munition bei 0–5 % Schild
  game/GameClient.ts    Schnittstelle zum Spiel
  game/SimGame.ts       simuliertes Gate
  game/KryptonClient.ts echtes Spiel (folgt)
  discord/              Befehle, Menüs, Status, Chat
  config/schema.ts      alle Einstellungen mit Standardwerten
data/                   config.json, statistik.json, profil.json, limits.json
```

Entfernungen (Reichweite, Abstände) sind Schätzwerte und werden nach der HAR-Aufnahme an Krypton angepasst.
