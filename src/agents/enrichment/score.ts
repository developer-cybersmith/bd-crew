/**
 * Enrichment — ICP-fit scoring.
 *
 * ICP: a voice-AI customer-automation product selling to US neobanks and
 * credit-card processors resembling Solid. The rubric scores four signals the
 * brief names. The score is fully deterministic: the same evidence always
 * yields the same verdict.
 */
import type { X402SessionPayer } from '../../integrations/x402/buyer.ts';

export interface CandidateSignals {
  /** Digital-first card product (a card API / modern issuing stack). */
  digitalFirstCard: boolean;
  /** High inbound support-call exposure. */
  highSupportCallVolume: boolean;
  /** Hiring for support or collections roles right now. */
  hiringSupportOrCollections: boolean;
  /** Funding stage, as the brief frames it: early_venture | growth | public | bootstrapped | unknown. */
  fundingStage: 'early_venture' | 'growth' | 'public' | 'bootstrapped' | 'unknown';
  /** Optional supporting facts, one per signal. */
  evidence?: string[];
}

export interface Candidate {
  domain: string;
  name?: string;
  signals: CandidateSignals;
}

export interface ScoredCompany {
  domain: string;
  name: string;
  fitScore: number;
  band: 'strong' | 'possible' | 'weak';
  pass: boolean;
  signals: CandidateSignals;
  reasons: string[];
  evidence: string[];
}

/** Signal weights. They sum to 100. */
export const WEIGHTS = {
  digitalFirstCard: 30,
  highSupportCallVolume: 25,
  hiringSupportOrCollections: 25,
  fundingStage: 20,
} as const;

export const PASS_THRESHOLD = Number(process.env.ICP_PASS_THRESHOLD ?? 60);

const FUNDING_POINTS: Record<CandidateSignals['fundingStage'], number> = {
  growth: 20,
  early_venture: 12,
  public: 8,
  bootstrapped: 4,
  unknown: 0,
};

/** Deterministic rubric. No network calls; safe to run on every candidate. */
export function scoreCompany(candidate: Candidate): ScoredCompany {
  const s = candidate.signals;
  const reasons: string[] = [];

  let score = 0;
  if (s.digitalFirstCard) {
    score += WEIGHTS.digitalFirstCard;
    reasons.push('digital-first card product');
  }
  if (s.highSupportCallVolume) {
    score += WEIGHTS.highSupportCallVolume;
    reasons.push('high support-call exposure');
  }
  if (s.hiringSupportOrCollections) {
    score += WEIGHTS.hiringSupportOrCollections;
    reasons.push('hiring support/collections roles');
  }
  const funding = FUNDING_POINTS[s.fundingStage];
  score += funding;
  if (funding > 0) reasons.push(`funding stage: ${s.fundingStage}`);

  const fitScore = Math.min(100, score);
  return {
    domain: candidate.domain,
    name: candidate.name ?? candidate.domain,
    fitScore,
    band: fitScore >= 75 ? 'strong' : fitScore >= PASS_THRESHOLD ? 'possible' : 'weak',
    pass: fitScore >= PASS_THRESHOLD,
    signals: s,
    reasons,
    evidence: s.evidence ?? [],
  };
}

/** Score one candidate against the deterministic ICP rubric. */
export function scoreCandidate(candidate: Candidate): ScoredCompany {
  return scoreCompany(candidate);
}

export function scoreCohort(candidates: Candidate[]): ScoredCompany[] {
  return candidates.map(scoreCompany).sort((a, b) => b.fitScore - a.fitScore);
}
