import { env } from "../config/env.js";
import { fail } from "../utils/apiResponse.js";

// No app code ever reads req.headers.host/req.hostname to build a URL,
// redirect, or link — but that alone isn't a control, it just means
// nothing is currently exploitable through it. This middleware is the
// actual control: reject any request whose Host / X-Forwarded-Host header
// isn't one of env.ALLOWED_HOSTS before anything else runs, so an
// attacker-supplied Host value never reaches routing, logging, or any
// future code that might use it (VAPT: Host header injection).
//
// Exempts /health and /metrics — internal monitoring hits these directly
// on the Node port, bypassing the reverse proxy entirely, so their Host
// header is whatever that tool sends (e.g. "localhost:4000"), not the
// public domain.
const EXEMPT_PATHS = new Set(["/health", "/health/ready", "/metrics"]);

// Strict hostname label characters (letters, digits, hyphens, dots) — rejects
// whitespace, "@", "/", "?", "#", or control characters in Host headers.
const PLAIN_HOSTNAME_RE = /^[a-z0-9.-]+$/i;
const IPV6_LITERAL_RE = /^\[[0-9a-f:]+\]$/i;

function isValidPort(portStr) {
  if (!/^\d{1,5}$/.test(portStr)) return false;
  const port = Number(portStr);
  return port >= 1 && port <= 65535;
}

/**
 * Safely extract and strictly validate the bare hostname from a Host /
 * X-Forwarded-Host header value (`host` or `host:port`).
 *
 * Rejects:
 *   - `@` userinfo injection (e.g. `allowed.com:@evil.com`, `allowed.com:443@evil.com`)
 *   - non-numeric or out-of-range ports (e.g. `allowed.com:evil`)
 *   - trailing garbage after IPv6 brackets (e.g. `[::1]garbage`)
 */
export function extractHostname(rawHost) {
  if (typeof rawHost !== "string") return null;
  const trimmed = rawHost.trim();
  if (!trimmed) return null;

  // IPv6 literal: starts with '[', ends with ']' or ']:port'
  if (trimmed.startsWith("[")) {
    const bracketClose = trimmed.indexOf("]");
    if (bracketClose === -1) return null;
    const hostPart = trimmed.slice(0, bracketClose + 1);
    const rest = trimmed.slice(bracketClose + 1);
    if (!IPV6_LITERAL_RE.test(hostPart)) return null;
    if (rest !== "") {
      if (!rest.startsWith(":") || !isValidPort(rest.slice(1))) return null;
    }
    return hostPart.toLowerCase();
  }

  // Plain hostname/IPv4, optionally followed by :port (at most one colon)
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx === -1) {
    return PLAIN_HOSTNAME_RE.test(trimmed) ? trimmed.toLowerCase() : null;
  }

  const hostPart = trimmed.slice(0, colonIdx);
  const portPart = trimmed.slice(colonIdx + 1);
  if (!hostPart || !PLAIN_HOSTNAME_RE.test(hostPart)) return null;
  if (!isValidPort(portPart)) return null;
  return hostPart.toLowerCase();
}

export function hostValidation(req, res, next) {
  if (EXEMPT_PATHS.has(req.path)) return next();

  const rawHost = req.headers.host;
  if (!rawHost) {
    return fail(res, "Missing Host header.", 400);
  }

  // --- Reverse-proxy path ---
  // Behind Apache mod_proxy ([P,L]) or Nginx, X-Forwarded-Host may be set
  // (or appended as "client-sent, proxy-appended"). Every comma-separated
  // entry must be valid and in env.ALLOWED_HOSTS — checking only [0] would
  // allow an attacker to bypass validation by sending:
  //   Host: evil.com
  //   X-Forwarded-Host: <allowed-domain>
  // which Apache turns into "X-Forwarded-Host: <allowed-domain>, evil.com".
  const xfh = req.headers["x-forwarded-host"];
  if (xfh !== undefined) {
    const rawValues = Array.isArray(xfh) ? xfh.join(",") : String(xfh);
    const entries = rawValues
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    if (entries.length === 0) {
      return fail(res, "Request rejected: malformed X-Forwarded-Host header.", 400);
    }

    const parsedHosts = [];
    for (const entry of entries) {
      const h = extractHostname(entry);
      if (!h || !env.ALLOWED_HOSTS.includes(h)) {
        return fail(
          res,
          "Request rejected: unrecognized X-Forwarded-Host header.",
          400,
        );
      }
      parsedHosts.push(h);
    }

    req.validatedHostname = parsedHosts[parsedHosts.length - 1];
    return next();
  }

  // --- Direct connection path (no proxy) ---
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
