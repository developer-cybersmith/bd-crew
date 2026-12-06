/**
 * Enrichment — ICP-fit scoring.
 *
 * ICP: a voice-AI customer-automation product selling to US neobanks and
 * credit-card processors resembling Solid. The rubric scores four signals the
 * brief names, and can spend per-request over x402 for a model's read on the
 * same evidence. The deterministic score is the gate; inference annotates it.
 */
import { ExternalError } from '../../lib/errors.ts';
import { resolveNetwork } from '../../lib/network.ts';
import { buy, type X402SessionPayer } from '../../integrations/x402/buyer.ts';
import { inferenceRoute } from '../../integrations/buy/client.ts';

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
  /** Present only when inference was bought over x402. */
  inference?: { note: string; txHash?: string; payer?: string };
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

export interface ScoreOptions {
  /** Buy a model's read over x402 for candidates that already pass the rubric. */
  useInference?: boolean;
  endpoint?: string;
  maxAmountUsd?: string;
  /** Pay from this Altana session rather than a plain key. */
  session?: X402SessionPayer;
}

/**
 * Score a candidate, optionally annotating a passing one with paid inference.
 * The paid call is a real x402 purchase (evidence: the settlement tx hash).
 */
export async function scoreCandidate(candidate: Candidate, options: ScoreOptions = {}): Promise<ScoredCompany> {
  const scored = scoreCompany(candidate);
  if (!options.useInference || !scored.pass) return scored;

  const endpoint = options.endpoint ?? inferenceRoute();
  if (!endpoint) return scored;

  const net = resolveNetwork();
  const prompt = `Score ICP fit 0-100 for a voice-AI customer-automation seller targeting neobanks/card processors.\nCompany: ${scored.name} (${scored.domain})\nSignals: ${JSON.stringify(scored.signals)}`;
  try {
    const result = await buy(net, {
      url: endpoint,
      method: 'POST',
      body: JSON.stringify({ prompt, max_tokens: 200 }),
      maxAmountUsd: options.maxAmountUsd ?? process.env.X402_MAX_AMOUNT_PER_PAYMENT ?? '0.50',
      ...(options.session ? { session: options.session } : {}),
    });
    return {
      ...scored,
      inference: {
        note: result.body.slice(0, 500),
        ...(result.txHash ? { txHash: result.txHash } : {}),
        ...(options.session ? { payer: options.session.address } : {}),
      },
    };
  } catch (err) {
    // Inference is an annotation, never the gate: a failed paid call must not
    // change the deterministic verdict.
    throw new ExternalError(`paid inference failed for ${scored.domain}: ${(err as Error).message}`, { retryable: true });
  }
}

export function scoreCohort(candidates: Candidate[]): ScoredCompany[] {
  return candidates.map(scoreCompany).sort((a, b) => b.fitScore - a.fitScore);
}
