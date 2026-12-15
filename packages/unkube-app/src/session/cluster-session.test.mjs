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

  it("createCluster registers and selects without booting", () => {
    _resetClusterSessionForTests();
    const s = createClusterSession();
    assert.equal(s.snapshot().activeClusterId, null);
    const c = s.createCluster({ name: "demo", flavor: "kubesolo" });
    assert.equal(c.flavor, "kubesolo");
    assert.equal(s.snapshot().activeClusterId, c.id);
    assert.equal(s.snapshot().clusters.length, 1);
    assert.equal(s.snapshot().cpState, "Absent");
    const k3s = s.createCluster({ name: "future", flavor: "k3s" });
    assert.equal(k3s.flavor, "k3s");
    s.selectCluster(c.id);
    assert.equal(s.snapshot().activeCluster?.name, "demo");
  });
});
