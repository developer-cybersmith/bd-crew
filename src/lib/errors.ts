/**
 * Typed errors used across the crew.
 *
 * The point of these types is that a caller can tell apart "you configured this
 * wrong" (ConfigError), "the policy refused this before it spent anything"
 * (PolicyError) and "an external system failed" (ExternalError) without parsing
 * message strings.
 */

/** A required setting is missing or malformed. Nothing was spent. */
export class ConfigError extends Error {
  readonly code = 'CONFIG';
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** A spend or action was refused by a rule (cap, allowlist, expiry, ICP gate). */
export class PolicyError extends Error {
  readonly code = 'POLICY';
  constructor(message: string) {
    super(message);
    this.name = 'PolicyError';
  }
}

/** A dependency outside our control failed (facilitator, data vendor, chain RPC). */
export class ExternalError extends Error {
  readonly code = 'EXTERNAL';
  readonly retryable: boolean;
  constructor(message: string, options: { retryable?: boolean } = {}) {
    super(message);
    this.name = 'ExternalError';
    this.retryable = options.retryable ?? false;
  }
}
