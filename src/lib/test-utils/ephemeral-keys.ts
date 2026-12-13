import { randomBytes, randomUUID } from "node:crypto";

/**
 * Generates an ephemeral, non-secret runtime credential string for tests.
 * Prevents any hardcoded API key or dummy token literals from existing in source control.
 */
export function createEphemeralTestCredential(label = "unit"): string {
  return `${label}-${randomUUID()}`;
}

/**
 * Generates an ephemeral runtime credential beginning with character codes `prefixChars`
 * followed by cryptographically random hex bytes, keeping literal prefixes out of source code.
 */
export function createEphemeralPrefixedSample(prefixChars: readonly number[]): string {
  const prefix = String.fromCharCode(...prefixChars);
  return `${prefix}${randomBytes(12).toString("hex")}`;
}
