import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isAllowlistedAuthHost,
  parseProxyPath,
  resolveUpstream,
  upstreamUrl,
} from "../src/upstream.ts";

describe("resolveUpstream", () => {
  it("maps allowlisted aliases", () => {
    assert.equal(resolveUpstream("docker.io")?.host, "registry-1.docker.io");
    assert.equal(resolveUpstream("ghcr.io")?.host, "ghcr.io");
    assert.equal(resolveUpstream("quay.io")?.host, "quay.io");
    assert.equal(resolveUpstream("registry.k8s.io")?.host, "registry.k8s.io");
  });

  it("rejects unknown or malicious hosts", () => {
    assert.equal(resolveUpstream("evil.com"), null);
    assert.equal(resolveUpstream("169.254.169.254"), null);
    assert.equal(resolveUpstream("docker.io/evil"), null);
    assert.equal(resolveUpstream("docker.io:443"), null);
  });
});

describe("parseProxyPath", () => {
  it("parses ping", () => {
    assert.deepEqual(parseProxyPath("/v2"), { kind: "ping" });
    assert.deepEqual(parseProxyPath("/v2/"), { kind: "ping" });
  });

  it("parses manifests, blobs, tags", () => {
    const m = parseProxyPath("/v2/docker.io/library/nginx/manifests/latest");
    assert.equal(m?.kind, "oci");
    if (m?.kind === "oci") {
      assert.equal(m.registry, "docker.io");
      assert.equal(m.ociPath, "library/nginx/manifests/latest");
      assert.equal(m.digestInUrl, null);
    }

    const digest =
      "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const b = parseProxyPath(`/v2/ghcr.io/org/app/blobs/${digest}`);
    assert.equal(b?.kind, "oci");
    if (b?.kind === "oci") {
      assert.equal(b.digestInUrl, digest);
    }

    const t = parseProxyPath("/v2/quay.io/coreos/etcd/tags/list");
    assert.equal(t?.kind, "oci");
  });

  it("rejects non-OCI or incomplete paths", () => {
    assert.equal(parseProxyPath("/"), null);
    assert.equal(parseProxyPath("/v2/docker.io"), null);
    assert.equal(parseProxyPath("/v2/docker.io/library/nginx"), null);
    assert.equal(parseProxyPath("/v2/docker.io/library/nginx/blobs/notadigest"), null);
  });
});

describe("upstreamUrl + auth allowlist", () => {
  it("builds https upstream URLs", () => {
    assert.equal(
      upstreamUrl("registry-1.docker.io", "library/nginx/manifests/latest", ""),
      "https://registry-1.docker.io/v2/library/nginx/manifests/latest",
    );
  });

  it("allowlists known auth hosts only", () => {
    assert.equal(isAllowlistedAuthHost("auth.docker.io"), true);
    assert.equal(isAllowlistedAuthHost("evil.com"), false);
  });
});
