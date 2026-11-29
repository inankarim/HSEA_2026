import { env } from "../config/env.js";
import { fail } from "../utils/apiResponse.js";

// No app code ever reads req.headers.host/req.hostname to build a URL,
// redirect, or link — but that alone isn't a control, it just means
// nothing is currently exploitable through it. This middleware is the
// actual control: reject any request whose Host header isn't one of
// env.ALLOWED_HOSTS before anything else runs, so an attacker-supplied
// Host value never reaches routing, logging, or any future code that
// might use it (VAPT: Host header injection).
//
// Exempts /health and /metrics — internal monitoring hits these directly
// on the Node port, bypassing the reverse proxy entirely, so their Host
// header is whatever that tool sends (e.g. "localhost:4000"), not the
// public domain.
const EXEMPT_PATHS = new Set(["/health", "/health/ready", "/metrics"]);

/**
 * Safely extract the bare hostname from a Host header value.
 *
 * RFC 7230 §5.4 — the Host header is "host [ ":" port ]".
 * We must handle three forms:
 *   example.com          → example.com
 *   example.com:443      → example.com
 *   [::1]:4000           → [::1]   (IPv6 literal — always bracketed)
 *
 * Using a simple split(":")[0] is WRONG for IPv6:
 *   "[::1]:4000".split(":")[0] === "["   (strips nothing useful)
 * and also wrong for a plain port-less IPv6 bracket.
 */
function extractHostname(rawHost) {
  if (!rawHost) return null;

  // IPv6 literal: starts with '[', ends with ']' or ']:port'
  if (rawHost.startsWith("[")) {
    const bracketClose = rawHost.indexOf("]");
    if (bracketClose === -1) return null; // malformed
    return rawHost.slice(0, bracketClose + 1).toLowerCase(); // keep brackets
  }

  // Plain hostname/IPv4, optionally followed by :port
  const colonIdx = rawHost.indexOf(":");
  return colonIdx === -1
    ? rawHost.toLowerCase()
    : rawHost.slice(0, colonIdx).toLowerCase();
}

export function hostValidation(req, res, next) {
  if (EXEMPT_PATHS.has(req.path)) return next();

  const rawHost = req.headers.host;
  if (!rawHost) {
    return fail(res, "Missing Host header.", 400);
  }

  // --- Reverse-proxy path ---
  // When nginx sits in front of Node it sets X-Forwarded-Host to the original
  // public domain (e.g. structuralexcellenceawardbd.com) and the internal
  // Host header becomes the upstream address (e.g. localhost:4000).
  // In that case validate X-Forwarded-Host against the whitelist and use it
  // as the canonical hostname — the internal Host is irrelevant and must NOT
  // be used for security decisions.
  const xfh = req.headers["x-forwarded-host"];
  if (xfh) {
    const firstXfh = xfh.split(",")[0].trim();
    const xfhHostname = extractHostname(firstXfh);
    if (!xfhHostname || !env.ALLOWED_HOSTS.includes(xfhHostname)) {
      return fail(
        res,
        "Request rejected: unrecognized X-Forwarded-Host header.",
        400,
      );
    }
    // X-Forwarded-Host is valid — expose it and skip the internal Host check.
    req.validatedHostname = xfhHostname;
    return next();
  }

  // --- Direct connection path (no proxy) ---
  // No X-Forwarded-Host present: validate the Host header itself.
  const hostname = extractHostname(rawHost);
  if (!hostname) {
    return fail(res, "Request rejected: malformed Host header.", 400);
  }

  if (!env.ALLOWED_HOSTS.includes(hostname)) {
    return fail(res, "Request rejected: unrecognized Host header.", 400);
  }

  req.validatedHostname = hostname;
  next();
}
