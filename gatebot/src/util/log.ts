type Level = 'info' | 'warn' | 'error' | 'debug';

const debugEnabled = process.env.DEBUG === '1';

function write(level: Level, scope: string, message: string, extra?: unknown): void {
    if (level === 'debug' && !debugEnabled) return;
    const time = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const line = `[${time}] [${level.toUpperCase()}] [${scope}] ${message}`;
    const out = level === 'error' || level === 'warn' ? console.error : console.log;
    if (extra !== undefined) out(line, extra);
    else out(line);
}

export function logger(scope: string) {
    return {
        info: (m: string, e?: unknown) => write('info', scope, m, e),
        warn: (m: string, e?: unknown) => write('warn', scope, m, e),
        error: (m: string, e?: unknown) => write('error', scope, m, e),
        debug: (m: string, e?: unknown) => write('debug', scope, m, e),
    };
}

export type Logger = ReturnType<typeof logger>;
