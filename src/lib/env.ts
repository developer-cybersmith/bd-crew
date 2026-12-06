/**
 * Environment loading and access.
 *
 * Real values come from `.env` (git-ignored). `.env.example` holds placeholders
 * only. Secrets are read from the process environment and never accepted as
 * function arguments, so they cannot leak into a log line or an evidence row.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigError } from './errors.ts';

let loaded = false;

/** Load `.env` once. Safe to call from every entrypoint. */
export function loadEnv(file = process.env.ENV_FILE ?? '.env'): void {
  if (loaded) return;
  loaded = true;
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return;
  try {
    process.loadEnvFile(path);
  } catch (err) {
    throw new ConfigError(`could not read ${file}: ${(err as Error).message}`);
  }
}

/** Read an optional variable. Blank strings count as unset. */
export function optional(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/** Read a required variable, or fail with a message that names it. */
export function required(name: string, hint?: string): string {
  const value = optional(name);
  if (!value) {
    throw new ConfigError(`missing required env var ${name}${hint ? ` — ${hint}` : ''}`);
  }
  return value;
}

/** Read a number with a fallback, or fail if the value is present but not a number. */
export function number(name: string, fallback?: number): number {
  const raw = optional(name);
  if (raw === undefined) {
    if (fallback === undefined) throw new ConfigError(`missing required env var ${name}`);
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) throw new ConfigError(`${name} must be a number, got ${JSON.stringify(raw)}`);
  return parsed;
}

/** Read a boolean (`true`/`1`/`yes`), with a fallback. */
export function bool(name: string, fallback = false): boolean {
  const raw = optional(name);
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

/** Read a comma-separated list, trimmed, blanks dropped. */
export function list(name: string, fallback: string[] = []): string[] {
  const raw = optional(name);
  if (raw === undefined) return fallback;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}
