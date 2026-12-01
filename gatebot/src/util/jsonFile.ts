import fs from 'fs';
import path from 'path';

/** Liest eine JSON-Datei, gibt bei Fehlen den Standardwert zurück. */
export function readJson<T>(file: string, fallback: T): T {
    try {
        if (!fs.existsSync(file)) return fallback;
        return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch (err) {
        // Kaputte Datei nicht überschreiben, sondern sichern
        const backup = `${file}.kaputt-${Date.now()}`;
        try {
            fs.copyFileSync(file, backup);
        } catch {
            /* ignorieren */
        }
        console.error(`[jsonFile] ${file} ist kein gültiges JSON, Sicherung unter ${backup}`);
        return fallback;
    }
}

/** Schreibt atomar: erst in eine Temp-Datei, dann umbenennen. So geht bei einem Absturz nichts kaputt. */
export function writeJson(file: string, data: unknown): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
}
