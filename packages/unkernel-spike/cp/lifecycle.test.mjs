import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CpState, NodeState, createLifecycle } from "./lifecycle.mjs";

describe("CP lifecycle", () => {
  it("boots to Ready and stops idempotently", () => {
    const life = createLifecycle();
    assert.equal(life.cpBoot(), CpState.Booting);
    assert.equal(life.cpBoot(), CpState.Booting); // idempotent
    assert.equal(life.cpReady(), CpState.Ready);
    assert.equal(life.cpStop(), CpState.Stopping);
    assert.equal(life.cpStop(), CpState.Stopping);
    assert.equal(life.cpAbsent(), CpState.Absent);
    assert.equal(life.cpAbsent(), CpState.Absent);
  });

  it("refuses worker Play until CP Ready", () => {
    const life = createLifecycle();
    assert.throws(() => life.nodePlay("w1"), /CP not Ready/);
    life.cpBoot();
    life.cpReady();
    assert.equal(life.nodePlay("w1"), NodeState.Booting);
  });

  it("worker Play/Stop contract (no TabOpen)", () => {
    const life = createLifecycle();
    life.cpBoot();
    life.cpReady();
    assert.equal(life.nodePlay("worker-1"), NodeState.Booting);
    assert.equal(life.nodes["worker-1"], NodeState.Booting);
    assert.ok(!("TabOpen" in NodeState));
    life.nodeReady("worker-1", { interim: true });
    assert.equal(life.nodes["worker-1"], NodeState.Ready);
    life.nodeStop("worker-1");
    life.nodeAbsent("worker-1");
    assert.equal(life.nodes["worker-1"], NodeState.Absent);
  });

  it("stopCluster clears workers and CP", () => {
    const life = createLifecycle();
    life.cpBoot();
    life.cpReady();
    life.nodePlay("a");
    life.nodeReady("a", { interim: true });
    const snap = life.stopCluster();
    assert.equal(snap.cp, CpState.Absent);
    assert.equal(snap.nodes.a, NodeState.Absent);
  });
});
