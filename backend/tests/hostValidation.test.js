import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  extractHostname,
  hostValidation,
} from "../src/middleware/hostValidation.middleware.js";
import { env } from "../src/config/env.js";

function makeMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("extractHostname", () => {
  test("extracts valid plain, ported, and IPv6 hostnames", () => {
    assert.equal(
      extractHostname("StructuralExcellenceAwardBD.com"),
      "structuralexcellenceawardbd.com",
    );
    assert.equal(extractHostname("localhost:4000"), "localhost");
    assert.equal(extractHostname("[::1]"), "[::1]");
    assert.equal(extractHostname("[::1]:4000"), "[::1]");
  });

  test("rejects @ userinfo, invalid ports, and malformed IPv6 suffixes", () => {
    assert.equal(extractHostname("localhost:@evil.com"), null);
    assert.equal(extractHostname("localhost:443@evil.com"), null);
    assert.equal(extractHostname("localhost:evil"), null);
    assert.equal(extractHostname("localhost:99999"), null);
    assert.equal(extractHostname("[::1]evil.com"), null);
    assert.equal(extractHostname("[::1]:abc"), null);
    assert.equal(extractHostname("localhost/evil"), null);
  });
});

describe("hostValidation middleware", () => {
  const allowedHost = env.ALLOWED_HOSTS[0] || "localhost";

  test("allows recognized Host header and exempt paths", () => {
    let calledNext = false;
    const req = { path: "/api/auth/me", headers: { host: allowedHost } };
    const res = makeMockRes();
    hostValidation(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, true);
    assert.equal(req.validatedHostname, allowedHost);

    let healthNext = false;
    hostValidation(
      { path: "/health", headers: { host: "127.0.0.1:4000" } },
      makeMockRes(),
      () => {
        healthNext = true;
      },
    );
    assert.equal(healthNext, true);
  });

  test("rejects evil Host and @/port-smuggling Host headers", () => {
    for (const badHost of [
      "evil.com",
      `${allowedHost}:@evil.com`,
      `${allowedHost}:443@evil.com`,
      `${allowedHost}:notaport`,
    ]) {
      let calledNext = false;
      const res = makeMockRes();
      hostValidation({ path: "/api/test", headers: { host: badHost } }, res, () => {
        calledNext = true;
      });
      assert.equal(calledNext, false, `Should reject Host: ${badHost}`);
      assert.equal(res.statusCode, 400);
    }
  });

  test("rejects multi-value X-Forwarded-Host containing an untrusted host", () => {
    let calledNext = false;
    const res = makeMockRes();
    hostValidation(
      {
        path: "/api/test",
        headers: {
          host: "localhost:4000",
          "x-forwarded-host": `${allowedHost}, evil.com`,
        },
      },
      res,
      () => {
        calledNext = true;
      },
    );
    assert.equal(calledNext, false);
    assert.equal(res.statusCode, 400);
  });

  test("allows valid X-Forwarded-Host when all entries are in ALLOWED_HOSTS", () => {
    let calledNext = false;
    const req = {
      path: "/api/test",
      headers: {
        host: "localhost:4000",
        "x-forwarded-host": allowedHost,
      },
    };
    const res = makeMockRes();
    hostValidation(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, true);
    assert.equal(req.validatedHostname, allowedHost);
  });
});
