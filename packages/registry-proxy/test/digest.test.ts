import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DigestError,
  parseSha256Digest,
  sha256Digest,
  verifyBlobResponse,
} from "../src/digest.ts";

describe("digest helpers", () => {
  it("normalizes sha256 digests", () => {
    const d =
      "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    assert.equal(
      parseSha256Digest(d),
      "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
    assert.equal(parseSha256Digest("sha256:dead"), null);
  });

  it("hashes known bytes", async () => {
    const empty = await sha256Digest(new ArrayBuffer(0));
    assert.equal(
      empty,
      "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("accepts matching blob body", async () => {
    const body = new TextEncoder().encode("hello");
    const digest = await sha256Digest(body.buffer as ArrayBuffer);
    const res = new Response(body, { status: 200 });
    const { verified, response } = await verifyBlobResponse(res, digest);
    assert.equal(verified, true);
    assert.equal(await response.text(), "hello");
    assert.equal(response.headers.get("Docker-Content-Digest"), digest);
  });

  it("rejects mismatch", async () => {
    const wrong =
      "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const res = new Response("nope", { status: 200 });
    await assert.rejects(
      () => verifyBlobResponse(res, wrong),
      (err: unknown) => err instanceof DigestError,
    );
  });
});
