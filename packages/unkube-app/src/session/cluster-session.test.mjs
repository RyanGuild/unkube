import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createClusterSession,
  _resetClusterSessionForTests,
} from "./cluster-session.js";

describe("ClusterSession soft-nav", () => {
  it("bumpNav does not recreate session id or dispose life", () => {
    _resetClusterSessionForTests();
    const s = createClusterSession();
    const id = s.sessionId;
    const life = s.life;
    assert.equal(s.bumpNav(), 1);
    assert.equal(s.bumpNav(), 2);
    assert.equal(s.sessionId, id);
    assert.equal(s.life, life);
    assert.equal(s.snapshot().navGeneration, 2);
    assert.equal(s.snapshot().cpState, "Absent");
  });
});
