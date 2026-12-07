/**
 * Evidence ledger.
 *
 * Every claim the submission makes is anchored to a Celo mainnet transaction or
 * a replayable artifact. Rows are appended as JSON Lines; the markdown table in
 * evidence/README.md can be regenerated from them.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type EvidenceKind =
  | 'erc8004-registration'
  | 'erc8021-tagged-tx'
  | 'x402-payment'
  | 'x402-settlement-received'
  | 'agentvault-checkout'
  | 'agentvault-login'
  | 'altana-session-grant'
  | 'altana-x402-approval'
  | 'altana-session-spend'
  | 'altana-revocation'
  | 'artifact'
  | 'note';

export interface EvidenceRow {
  /** Short claim, as it should read to a judge. */
  claim: string;
  kind: EvidenceKind;
  /** Transaction hash, when the evidence is on-chain. */
  txHash?: string;
  /** Celoscan / 8004scan / recording link. */
  url?: string;
  /** Free-form note (payer address, amount, agent id, …). */
  note?: string;
  ts: string;
}

function ledgerPath(): string {
  return resolve(process.cwd(), process.env.EVIDENCE_FILE ?? 'evidence/rows.jsonl');
}

export function recordEvidence(row: Omit<EvidenceRow, 'ts'> & { ts?: string }): EvidenceRow {
  const path = ledgerPath();
  mkdirSync(dirname(path), { recursive: true });
  const full: EvidenceRow = { ...row, ts: row.ts ?? new Date().toISOString() };
  appendFileSync(path, `${JSON.stringify(full)}\n`, 'utf8');
  return full;
}

export function readEvidence(): EvidenceRow[] {
  const path = ledgerPath();
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as EvidenceRow);
}

/** Render the ledger as the README evidence table body. */
export function renderTable(rows = readEvidence()): string {
  const header = '| # | Claim | Kind | Tx hash | Link | Note |\n|---|---|---|---|---|---|';
  const body = rows
    .map((r, i) => `| ${i + 1} | ${r.claim} | ${r.kind} | ${r.txHash ?? '—'} | ${r.url ?? '—'} | ${r.note ?? '—'} |`)
    .join('\n');
  return `${header}\n${body}`;
}

export function writeTable(path = 'evidence/README.table.md'): string {
  const out = resolve(process.cwd(), path);
  writeFileSync(out, `${renderTable()}\n`, 'utf8');
  return out;
}
