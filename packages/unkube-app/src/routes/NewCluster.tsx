import { useNavigate } from "@solidjs/router";
import { createSignal } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";

export default function NewCluster() {
  const { session } = useClusterSession();
  const navigate = useNavigate();
  const [name, setName] = createSignal("local");
  const [flavor, setFlavor] = createSignal<"kubesolo" | "k3s">("kubesolo");

  function submit(e: Event) {
    e.preventDefault();
    const entry = session.createCluster({
      name: name(),
      flavor: flavor(),
    });
    navigate("/");
    return entry;
  }

  return (
    <>
      <header class="page-head">
        <h1>New cluster</h1>
        <p class="lead">
          Create a browser cluster, then Boot the control plane. Soft-nav keeps
          kernels alive while you browse resources.
        </p>
      </header>

      <form class="create-form" onSubmit={submit}>
        <label class="field">
          <span class="field-label">Name</span>
          <input
            type="text"
            value={name()}
            onInput={(e) => setName(e.currentTarget.value)}
            placeholder="local"
            required
            autocomplete="off"
          />
        </label>

        <fieldset class="field flavor-field">
          <legend class="field-label">Control plane</legend>
          <label class="flavor-option">
            <input
              type="radio"
              name="flavor"
              checked={flavor() === "kubesolo"}
              onChange={() => setFlavor("kubesolo")}
            />
            <span>
              <strong>KubeSolo</strong>
              <em>Alpine + KubeSolo — available now (single-node)</em>
            </span>
          </label>
          <label class="flavor-option">
            <input
              type="radio"
              name="flavor"
              checked={flavor() === "k3s"}
              onChange={() => setFlavor("k3s")}
            />
            <span>
              <strong>k3s</strong>
              <em>Listed for multi-worker later — Boot gated until M4</em>
            </span>
          </label>
        </fieldset>

        <div class="row">
          <button type="submit" class="primary">
            Create cluster
          </button>
        </div>
      </form>
    </>
  );
}
