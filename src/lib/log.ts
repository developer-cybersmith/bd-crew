/**
 * Structured logging: JSON Lines on stderr, never stdout.
 *
 * Keys that look like secrets are replaced with `[redacted]` before anything is
 * written, so a careless `log.info('login', { password })` still cannot leak.
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const REDACT = ['password', 'token', 'secret', 'authorization', 'cookie', 'apikey', 'api_key', 'privatekey'];

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = REDACT.some((r) => key.toLowerCase().includes(r)) ? '[redacted]' : redact(item);
    }
    return out;
  }
  return value;
}

export class Logger {
  constructor(
    private readonly component: string,
    private readonly level: LogLevel = (process.env.LOG_LEVEL as LogLevel) ?? 'info',
  ) {}

  debug(msg: string, fields: Record<string, unknown> = {}): void { this.emit('debug', msg, fields); }
  info(msg: string, fields: Record<string, unknown> = {}): void { this.emit('info', msg, fields); }
  warn(msg: string, fields: Record<string, unknown> = {}): void { this.emit('warn', msg, fields); }
  error(msg: string, fields: Record<string, unknown> = {}): void { this.emit('error', msg, fields); }

  private emit(level: LogLevel, msg: string, fields: Record<string, unknown>): void {
    if (LEVELS[level] < LEVELS[this.level]) return;
    const record = {
      ts: new Date().toISOString(),
      level,
      component: this.component,
      msg,
      ...(redact(fields) as Record<string, unknown>),
    };
    try {
      process.stderr.write(`${JSON.stringify(record)}\n`);
    } catch { /* logging must never change behaviour */ }
  }
}
