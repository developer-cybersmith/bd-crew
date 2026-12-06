/**
 * Messenger — first-touch draft composer.
 *
 * SAFETY INVARIANT: this module has no send path. It writes drafts to a review
 * queue only. Nothing leaves the system until a human approves it elsewhere.
 */
import { appendFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { keccak256, toHex } from 'viem';
import type { Contact } from '../people_finder/proxycurl.ts';
import type { ScoredCompany } from '../enrichment/score.ts';

export interface Draft {
  draftId: string;
  to: Contact;
  subject: string;
  body: string;
  /** The scored signals the draft is grounded in. */
  groundedIn: string[];
  createdAt: string;
  status: 'pending_review';
}

function queuePath(): string {
  return resolve(process.cwd(), process.env.REVIEW_QUEUE_FILE ?? '.state/review_queue.jsonl');
}

/** Compose one draft. Pure: builds text from the contact and the company signals. */
export function composeDraft(contact: Contact, scored: ScoredCompany): Draft {
  const hook = scored.reasons[0] ?? 'your card product';
  const subject = `${contact.company.replace(/^www\./, '')}: cutting support-call volume`;
  const body = [
    `Hi ${contact.name.split(' ')[0]},`,
    '',
    `I noticed ${contact.company} is ${hook}. We help neobanks and card issuers deflect high inbound support calls with voice automation on the first line.`,
    '',
    `Worth a 15-minute look? Happy to send a short teardown of where the calls originate.`,
    '',
    '— the BD Crew (on behalf of the operator)',
  ].join('\n');
  return {
    draftId: `draft_${keccak256(toHex(`${contact.domain}:${contact.name}`)).slice(2, 18)}`,
    to: contact,
    subject,
    body,
    groundedIn: scored.reasons,
    createdAt: new Date().toISOString(),
    status: 'pending_review',
  };
}

/** Queue a draft for human review. This is the only write the messenger makes. */
export function queueDraft(draft: Draft, file?: string): Draft {
  const path = file ? resolve(process.cwd(), file) : queuePath();
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(draft)}\n`, 'utf8');
  return draft;
}

export function draftFor(contact: Contact, scored: ScoredCompany, file?: string): Draft {
  return queueDraft(composeDraft(contact, scored), file);
}

export function pendingDrafts(file?: string): Draft[] {
  const path = file ? resolve(process.cwd(), file) : queuePath();
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as Draft);
}
