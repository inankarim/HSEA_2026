/**
 * canonicalUrl.js
 *
 * Single source of truth for building absolute URLs (password-reset links,
 * email confirmation links, redirects, etc.) from a SERVER-SIDE configured
 * canonical origin — never from req.headers.host or req.hostname.
 *
 * Host Header Injection defence (VAPT):
 *   An attacker can send any Host header value they like. If code builds
 *   URLs using that header (e.g. `${req.protocol}://${req.hostname}/reset`)
 *   the resulting link in a password-reset email will point at the attacker's
 *   domain, letting them capture tokens. This helper removes that risk by
 *   always using the value of CANONICAL_ORIGIN from the environment.
 *
 * Usage:
 *   import { buildUrl } from "../utils/canonicalUrl.js";
 *
 *   // In a password-reset or email-confirmation service:
 *   const link = buildUrl(`/api/auth/reset-password?token=${token}`);
 *   // → "https://structuralexcellenceawardbd.com/api/auth/reset-password?token=…"
 *
 * Configuration:
 *   Set CANONICAL_ORIGIN in .env to the full origin (scheme + host, no
 *   trailing slash) for the production domain, e.g.:
 *     CANONICAL_ORIGIN=https://structuralexcellenceawardbd.com
 *   Falls back to the first entry in CORS_ORIGIN when not set, which is
 *   correct for most single-domain deployments.
 */

import { env } from "../config/env.js";

/**
 * Returns the canonical origin (e.g. "https://structuralexcellenceawardbd.com").
 * Throws at startup if no origin can be determined — fail fast rather than
 * silently building broken or insecure links.
 */
export function getCanonicalOrigin() {
  const origin = env.CANONICAL_ORIGIN;
  if (!origin) {
    throw new Error(
      "CANONICAL_ORIGIN is not configured. Set it in .env to the full " +
        "public origin of this application (e.g. https://example.com).",
    );
  }
  // Strip any accidental trailing slash for consistency.
  return origin.replace(/\/$/, "");
}

/**
 * Build an absolute URL using the server-side canonical origin.
 *
 * @param {string} path - Must start with "/".
 * @returns {string} Absolute URL, e.g. "https://example.com/api/auth/reset?token=…"
 */
export function buildUrl(path) {
  if (!path.startsWith("/")) {
    throw new Error(`buildUrl: path must start with "/", got: ${path}`);
  }
  return `${getCanonicalOrigin()}${path}`;
}
