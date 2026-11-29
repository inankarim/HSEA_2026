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

  // Reject X-Forwarded-Host if it doesn't match the validated Host so an
  // attacker cannot smuggle an evil host through a header the app (or any
  // library it calls) might prefer over the real Host.
  const xfh = req.headers["x-forwarded-host"];
  if (xfh) {
    // X-Forwarded-Host may be a comma-separated list (multiple proxies);
    // only the first value (closest proxy) is relevant.
    const firstXfh = xfh.split(",")[0].trim();
    const xfhHostname = extractHostname(firstXfh);
    const hostHostname = extractHostname(rawHost);
    if (xfhHostname !== hostHostname) {
      return fail(
        res,
        "Request rejected: X-Forwarded-Host mismatch.",
        400,
      );
    }
  }

  const hostname = extractHostname(rawHost);
  if (!hostname) {
    return fail(res, "Request rejected: malformed Host header.", 400);
  }

  if (!env.ALLOWED_HOSTS.includes(hostname)) {
    return fail(res, "Request rejected: unrecognized Host header.", 400);
  }

  // Expose a sanitised, server-side-verified hostname on the request so
  // any future code that needs the hostname (e.g. canonical URL building)
  // uses this vetted value instead of re-reading req.headers.host.
  req.validatedHostname = hostname;

  next();
}
