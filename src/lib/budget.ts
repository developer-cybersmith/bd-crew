/**
 * Budget guard.
 *
 * This is the crew's own ledger of what it may spend for one engagement. It is a
 * LOCAL mirror of the client's budget; the authoritative limit is the Altana
 * session key enforced on-chain. Both must agree: this one refuses first and
 * cheaply, and the session key refuses on-chain if this one is bypassed.
 *
 * State lives in a JSON file so a crash does not reset the count.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { PolicyError } from './errors.ts';
import { number } from './env.ts';

export interface Spend {
  ts: string;
  purpose: string;
  amountUsd: number;
  txHash?: string;
}

export interface BudgetState {
  capUsd: number;
  spent: Spend[];
}

function statePath(file?: string): string {
  return resolve(process.cwd(), file ?? process.env.BUDGET_FILE ?? '.state/budget.json');
}

export class Budget {
  private state: BudgetState;

  constructor(capUsd: number, file?: string) {
    this.file = statePath(file);
    if (existsSync(this.file)) {
      this.state = JSON.parse(readFileSync(this.file, 'utf8')) as BudgetState;
      this.state.capUsd = capUsd; // an explicit cap wins over the stored one
    } else {
      this.state = { capUsd, spent: [] };
      this.persist();
    }
  }

  private readonly file: string;

  get cap(): number {
    return this.state.capUsd;
  }

  get spentUsd(): number {
    return this.state.spent.reduce((sum, s) => sum + s.amountUsd, 0);
  }

  get remainingUsd(): number {
    return Math.round((this.state.capUsd - this.spentUsd) * 1e6) / 1e6;
  }

  /** Throw unless `amountUsd` fits in the remaining budget. Spends nothing. */
  check(amountUsd: number, purpose: string): void {
    if (amountUsd < 0) throw new PolicyError(`negative spend ${amountUsd} for ${purpose}`);
    if (amountUsd > this.remainingUsd) {
      throw new PolicyError(
        `budget refused ${purpose}: $${amountUsd} exceeds remaining $${this.remainingUsd} of $${this.cap}`,
      );
    }
  }

  /** Record a spend that already fits. Call `check` first, or let this call it. */
  commit(amountUsd: number, purpose: string, txHash?: string): Spend {
    this.check(amountUsd, purpose);
    const spend: Spend = { ts: new Date().toISOString(), purpose, amountUsd, ...(txHash ? { txHash } : {}) };
    this.state.spent.push(spend);
    this.persist();
    return spend;
  }

  private persist(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
  }
}

/** Build the budget for a run from env (`COHORT_BUDGET_USD`, the client's commission). */
export function budgetFromEnv(): Budget {
  return new Budget(number('COHORT_BUDGET_USD', 25));
}
