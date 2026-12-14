import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { corsHeaders, isAllowedOrigin } from "../src/cors.ts";

describe("isAllowedOrigin", () => {
  it("allows github.io and subdomains", () => {
    assert.equal(isAllowedOrigin("https://user.github.io"), true);
    assert.equal(isAllowedOrigin("https://org.github.io"), true);
    assert.equal(isAllowedOrigin("https://github.io"), true);
  });

  it("allows gitlab.io and subdomains", () => {
    assert.equal(isAllowedOrigin("https://group.gitlab.io"), true);
    assert.equal(isAllowedOrigin("https://gitlab.io"), true);
  });

  it("allows localhost and 127.0.0.1 with ports", () => {
    assert.equal(isAllowedOrigin("http://localhost:5173"), true);
    assert.equal(isAllowedOrigin("http://127.0.0.1:8787"), true);
    assert.equal(isAllowedOrigin("http://127.0.0.1:5177"), true);
  });

  it("allows Cloudflare Pages / Workers hosts", () => {
    assert.equal(isAllowedOrigin("https://unkube.pages.dev"), true);
    assert.equal(isAllowedOrigin("https://foo.bar.pages.dev"), true);
    assert.equal(isAllowedOrigin("https://unkube-registry-proxy.workers.dev"), true);
  });

  it("rejects other hosts", () => {
    assert.equal(isAllowedOrigin("https://evil.example"), false);
    assert.equal(isAllowedOrigin("https://github.com"), false);
    assert.equal(isAllowedOrigin("https://notgithub.io"), false);
    assert.equal(isAllowedOrigin(null), false);
  });
});

describe("corsHeaders", () => {
  it("reflects allowed Origin", () => {
    const h = corsHeaders("https://demo.github.io");
    assert.equal(h.get("Access-Control-Allow-Origin"), "https://demo.github.io");
    assert.equal(h.get("Vary"), "Origin");
  });

  it("omits ACAO for disallowed Origin", () => {
    const h = corsHeaders("https://evil.example");
    assert.equal(h.get("Access-Control-Allow-Origin"), null);
  });
});
