# unkube HTML custom elements — formal spec

Typed HTML DSL for declaring a local (browser / unkube) Kubernetes-shaped cluster. **Source of truth for markup shape:** `docs/dream-cluster.html`. This document is the prose contract; the typecheckable package lives under `spec/`.

## Design decisions (locked)

| Decision | Spec |
| --- | --- |
| DOM model | **Light DOM only** — no Shadow DOM. Children are real DOM nodes; CSS and tooling see them. |
| Structure | **Nested tags.** Namespaced resources live inside `<unkube-ns>`. Cluster-scoped kinds sit directly under `<unkube-cluster>`. |
| Images | **No Dockerfile / BuildKit in-tree.** Images are already built and pushed; `image=` is a **string reference** only (registry/tag or digest). A Cloudflare Worker registry proxy (CORS / digests) is a **separate concern** and is not modeled by these elements. |
| ConfigMaps | Have a `type` attribute (`env`, `yaml`, …) that selects how text content is interpreted. |
| Escape hatch | `<unkube-manifest>` holds raw multi-doc YAML for CRDs and uncommon kinds. |
| Booleans | HTML presence / empty-string convention: attribute present (or `=""`) means true; absent means false. Examples: `autostart`, `default`, `empty-dir`, `read-only`. |
| Tag aliases | Every abbreviated tag is also registered under a long form. **Both names map to one CustomElement class / one definition** (same attrs, same nesting). Dream markup keeps short names; long names are interchangeable. |

Runtime / k3s wiring is **out of scope** for this spec.

---

## Short ↔ long tag aliases

Both columns are valid HTML custom element names. Runtime must `customElements.define` each pair to the **same** class (or define once and alias).

| Short (dream) | Long | k8s Kind |
| --- | --- | --- |
| `unkube-ns` | `unkube-namespace` | Namespace |
| `unkube-sa` | `unkube-serviceaccount` | ServiceAccount |
| `unkube-sc` | `unkube-storageclass` | StorageClass |
| `unkube-cm` | `unkube-configmap` | ConfigMap |
| `unkube-cm-mount` | `unkube-configmap-mount` | (helper) |
| `unkube-deploy` | `unkube-deployment` | Deployment |
| `unkube-sts` | `unkube-statefulset` | StatefulSet |
| `unkube-ds` | `unkube-daemonset` | DaemonSet |
| `unkube-cj` | `unkube-cronjob` | CronJob |
| `unkube-svc` | `unkube-service` | Service |
| `unkube-ing` | `unkube-ingress` | Ingress |
| `unkube-netpol` | `unkube-networkpolicy` | NetworkPolicy |
| `unkube-hpa` | `unkube-horizontalpodautoscaler` | HorizontalPodAutoscaler |
| `unkube-pdb` | `unkube-poddisruptionbudget` | PodDisruptionBudget |
| `unkube-quota` | `unkube-resourcequota` | ResourceQuota |
| `unkube-pvc` | `unkube-persistentvolumeclaim` | PersistentVolumeClaim |

Tags with no short/long pair (already descriptive): `unkube-cluster`, `unkube-node`, `unkube-role`, `unkube-clusterrole`, `unkube-rule`, `unkube-rolebinding`, `unkube-clusterrolebinding`, `unkube-secret`, `unkube-job`, `unkube-env`, `unkube-probe`, `unkube-resources`, `unkube-volume`, `unkube-mount`, `unkube-cmd`, `unkube-arg`, `unkube-toleration`, `unkube-host`, `unkube-path`, `unkube-tls`, `unkube-allow`, `unkube-limitrange`, `unkube-manifest`.

---

## Tag inventory

### Cluster root & topology

| Tag | k8s mapping (notes) | Scope |
| --- | --- | --- |
| `unkube-cluster` | Local cluster instance (not a k8s API object) | document |
| `unkube-node` | Node / VM slice for the local cluster | cluster |
| `unkube-ns` / `unkube-namespace` | `Namespace` | cluster |

### RBAC

| Tag | k8s mapping | Scope |
| --- | --- | --- |
| `unkube-sa` / `unkube-serviceaccount` | `ServiceAccount` | namespaced |
| `unkube-role` | `Role` | namespaced |
| `unkube-rolebinding` | `RoleBinding` | namespaced |
| `unkube-clusterrole` | `ClusterRole` | cluster |
| `unkube-clusterrolebinding` | `ClusterRoleBinding` | cluster |
| `unkube-rule` | Policy rule under Role / ClusterRole | child of role tags |

### Workloads

| Tag | k8s mapping | Scope |
| --- | --- | --- |
| `unkube-deploy` / `unkube-deployment` | `Deployment` | namespaced |
| `unkube-sts` / `unkube-statefulset` | `StatefulSet` | namespaced |
| `unkube-ds` / `unkube-daemonset` | `DaemonSet` | namespaced |
| `unkube-job` | `Job` | namespaced |
| `unkube-cj` / `unkube-cronjob` | `CronJob` | namespaced |

### Workload children (pod / container helpers)

| Tag | Purpose / mapping notes |
| --- | --- |
| `unkube-env` | Env from literal (`name`+`value`) or bulk (`from-cm` / `from-secret`) |
| `unkube-probe` | Liveness / readiness / startup probe (`type`, `path`, `port`) |
| `unkube-resources` | Requests / limits (`cpu`, `memory`, `cpu-limit`, `memory-limit`) |
| `unkube-volume` | Pod volume (e.g. `empty-dir`) |
| `unkube-mount` | VolumeMount (`name`, `path`; optional `host-path`, `read-only`) |
| `unkube-cm-mount` / `unkube-configmap-mount` | Mount a ConfigMap as a volume (`name`, `path`) |
| `unkube-cmd` | Container `command` entry (text content) |
| `unkube-arg` | Container `args` entry (text content) |
| `unkube-toleration` | Pod toleration |
| `unkube-pvc` / `unkube-persistentvolumeclaim` | `PersistentVolumeClaim` — standalone under ns, or volumeClaimTemplate-style under sts |

### Config & secrets

| Tag | k8s mapping | Content model |
| --- | --- | --- |
| `unkube-cm` / `unkube-configmap` | `ConfigMap` | Text: `env` lines (`KEY: value`) or YAML body when `type="yaml"` (optional `key=` for data key name) |
| `unkube-secret` | `Secret` | Text `KEY: value` lines, or `from=` external ref (e.g. `ci://dockerconfig`); `type` is Secret type string |

### Networking & ingress

| Tag | k8s mapping |
| --- | --- |
| `unkube-svc` / `unkube-service` | `Service` |
| `unkube-ing` / `unkube-ingress` | `Ingress` |
| `unkube-host` | Ingress rule host |
| `unkube-path` | Ingress HTTP path → service/port |
| `unkube-tls` | Ingress TLS block |
| `unkube-netpol` / `unkube-networkpolicy` | `NetworkPolicy` |
| `unkube-allow` | Ingress peer allow under netpol |

### Scaling, disruption, quotas

| Tag | k8s mapping |
| --- | --- |
| `unkube-hpa` / `unkube-horizontalpodautoscaler` | `HorizontalPodAutoscaler` |
| `unkube-pdb` / `unkube-poddisruptionbudget` | `PodDisruptionBudget` |
| `unkube-limitrange` | `LimitRange` |
| `unkube-quota` / `unkube-resourcequota` | `ResourceQuota` |

### Storage class

| Tag | k8s mapping | Scope |
| --- | --- | --- |
| `unkube-sc` / `unkube-storageclass` | `StorageClass` (`default` boolean → default annotation) | cluster |

### Escape hatch

| Tag | Purpose |
| --- | --- |
| `unkube-manifest` | Raw YAML (multi-doc `---` OK). May set `metadata.namespace` inside YAML even when the element is under the cluster root. |

---

## Nesting rules

```
unkube-cluster
├── unkube-node*
├── unkube-clusterrole*          → unkube-rule*
├── unkube-clusterrolebinding*
├── unkube-sc* | unkube-storageclass*
├── unkube-ns* | unkube-namespace*   (namespaced resources only)
│   ├── unkube-sa* | unkube-serviceaccount*
│   ├── unkube-role*             → unkube-rule*
│   ├── unkube-rolebinding*
│   ├── unkube-cm* | unkube-configmap*
│   ├── unkube-secret*
│   ├── unkube-deploy*|deployment* | sts*|statefulset* | ds*|daemonset*
│   │   | job* | cj*|cronjob*
│   │     └── (workload children: env, probe, resources, volume, mount,
│   │         cm-mount|configmap-mount, cmd, arg, toleration;
│   │         sts may nest pvc|persistentvolumeclaim)
│   ├── unkube-svc* | unkube-service*
│   ├── unkube-ing*|ingress*     → unkube-host* → unkube-path* ; unkube-tls*
│   ├── unkube-netpol*|networkpolicy* → unkube-allow*
│   ├── hpa*|horizontalpodautoscaler* | pdb*|poddisruptionbudget*
│   │   | limitrange* | quota*|resourcequota*
│   └── unkube-pvc* | unkube-persistentvolumeclaim*
└── unkube-manifest*
```

**Rules of thumb**

1. Only `unkube-cluster` may be a document-level root for the DSL.
2. Cluster-scoped kinds (`unkube-node`, `unkube-clusterrole`, `unkube-clusterrolebinding`, `unkube-sc` / `unkube-storageclass`, and typically `unkube-manifest`) are **direct** children of `unkube-cluster`.
3. Namespaced kinds appear **only** under `unkube-ns` / `unkube-namespace` (namespace name comes from the parent `name=`).
4. Workload helper tags are children of workload tags, not of the namespace element directly.
5. `unkube-rule` only under `unkube-role` / `unkube-clusterrole`.
6. `unkube-host` / `unkube-tls` only under `unkube-ing` / `unkube-ingress`; `unkube-path` only under `unkube-host`.
7. `unkube-allow` only under `unkube-netpol` / `unkube-networkpolicy`.
8. Short and long aliases are interchangeable everywhere nesting refers to that kind.

TypeScript encodes these as `ChildrenOf*` / parent maps in `spec/src/nesting.ts` where practical (structural types; runtime enforcement is later).

---

## Attributes (by tag)

Boolean attributes use presence / `""` → true. In TypeScript: `boolean | ""`.

### `unkube-cluster`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | Cluster id |
| `cpus` | string \| number | Local VM/CPU budget |
| `memory` | string \| number | MiB (as in dream: `3072`) |
| `autostart` | boolean \| `""` | Start when element connects |

### `unkube-node`

| Attr | Type | Notes |
| --- | --- | --- |
| `role` | string | e.g. `control-plane` |

### `unkube-ns` / `unkube-namespace`

| Attr | Type |
| --- | --- |
| `name` | string |

### RBAC: `unkube-sa` / `unkube-serviceaccount`, `unkube-role`, `unkube-clusterrole`

| Attr | Type |
| --- | --- |
| `name` | string |

### `unkube-rule`

| Attr | Type | Notes |
| --- | --- | --- |
| `api-groups` | string | Comma-separated; empty string = core |
| `resources` | string | Comma-separated |
| `verbs` | string | Comma-separated |

### `unkube-rolebinding` / `unkube-clusterrolebinding`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `role` | string | Role / ClusterRole name |
| `subject` | string | Compact form, e.g. `sa:checkout-api` or `sa:prometheus:observability` |

### `unkube-sc` / `unkube-storageclass`

| Attr | Type |
| --- | --- |
| `name` | string |
| `provisioner` | string |
| `default` | boolean \| `""` |

### Workloads (`unkube-deploy` / `deployment`, `sts` / `statefulset`, `ds` / `daemonset`, `job`, `cj` / `cronjob`)

Shared / common:

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `image` | string | **Image ref only** (no build). e.g. `ghcr.io/acme/checkout-api:pr-482` |
| `replicas` | string \| number | deploy / sts |
| `port` | string \| number | Primary container port |
| `sa` | string | ServiceAccount name |
| `service-name` | string | sts headless service name |
| `restart-policy` | string | job (`OnFailure`, …) |
| `schedule` | string | cj cron expression |

### `unkube-env`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | Literal env key |
| `value` | string | Literal value |
| `from-cm` | string | ConfigMap name (all keys / envFrom) |
| `from-secret` | string | Secret name |

### `unkube-probe`

| Attr | Type |
| --- | --- |
| `type` | `"readiness" \| "liveness" \| "startup" \| string` |
| `path` | string |
| `port` | string \| number |

### `unkube-resources`

| Attr | Type |
| --- | --- |
| `cpu` | string |
| `memory` | string |
| `cpu-limit` | string |
| `memory-limit` | string |

### `unkube-volume`

| Attr | Type |
| --- | --- |
| `name` | string |
| `empty-dir` | boolean \| `""` |

### `unkube-mount`

| Attr | Type |
| --- | --- |
| `name` | string |
| `path` | string |
| `host-path` | string |
| `read-only` | boolean \| `""` |

### `unkube-cm-mount` / `unkube-configmap-mount`

| Attr | Type |
| --- | --- |
| `name` | string |
| `path` | string |

### `unkube-toleration`

| Attr | Type |
| --- | --- |
| `operator` | string |
| `effect` | string |
| `key` | string (optional) |
| `value` | string (optional) |

### `unkube-cm` / `unkube-configmap`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `type` | `"env" \| "yaml" \| string` | Content interpretation |
| `key` | string | Data key when `type="yaml"` |

### `unkube-secret`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `type` | string | Secret `.type` (e.g. `Opaque`, `kubernetes.io/dockerconfigjson`) |
| `from` | string | External source ref |

### `unkube-svc` / `unkube-service`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `select` | string | Workload / label selector shorthand |
| `port` | string \| number | |
| `type` | string | `ClusterIP` / `NodePort` / … |
| `node-port` | string \| number | |
| `cluster-ip` | string | e.g. `None` for headless |

### `unkube-ing` / `unkube-ingress`

| Attr | Type |
| --- | --- |
| `name` | string |
| `class` | string |

### `unkube-host`

| Attr | Type |
| --- | --- |
| `name` | string |

### `unkube-path`

| Attr | Type |
| --- | --- |
| `path` | string |
| `service` | string |
| `port` | string \| number |

### `unkube-tls`

| Attr | Type |
| --- | --- |
| `secret` | string |
| `hosts` | string | Comma-separated |

### `unkube-netpol` / `unkube-networkpolicy`

| Attr | Type |
| --- | --- |
| `name` | string |
| `pod` | string | Target pod selector shorthand |

### `unkube-allow`

| Attr | Type |
| --- | --- |
| `from-pod` | string |
| `from-ns` | string |
| `ports` | string |

### `unkube-hpa` / `unkube-horizontalpodautoscaler`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `target` | string | e.g. `deploy/api` |
| `min` | string \| number | |
| `max` | string \| number | |
| `cpu` | string \| number | Target CPU utilization % |

### `unkube-pdb` / `unkube-poddisruptionbudget`

| Attr | Type |
| --- | --- |
| `name` | string |
| `select` | string |
| `min-available` | string \| number |

### `unkube-limitrange`

| Attr | Type |
| --- | --- |
| `name` | string |
| `default-cpu` | string |
| `default-memory` | string |
| `default-request-cpu` | string |
| `default-request-memory` | string |

### `unkube-quota` / `unkube-resourcequota`

| Attr | Type |
| --- | --- |
| `name` | string |
| `requests-cpu` | string |
| `requests-memory` | string |
| `pods` | string \| number |

### `unkube-pvc` / `unkube-persistentvolumeclaim`

| Attr | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `size` | string | |
| `access-modes` | string | e.g. `ReadWriteOnce` |
| `storage-class` | string | |
| `mount` | string | Path when nested under sts |

### `unkube-cmd` / `unkube-arg` / `unkube-manifest`

No required attributes. **Text content** is significant (command token, arg token, or YAML body).

---

## Content models

| Element | Content |
| --- | --- |
| Most structural tags | Element children only (whitespace ok) |
| `unkube-cm` / `unkube-configmap` | Text: env map or YAML per `type` |
| `unkube-secret` | Text key/value lines unless `from=` |
| `unkube-cmd`, `unkube-arg` | Single text token |
| `unkube-manifest` | Raw YAML (multi-document) |

---

## Mapping notes (HTML → k8s)

- **Namespace inheritance:** children of `<unkube-ns name="checkout">` (or `<unkube-namespace>`) map to `metadata.namespace: checkout` without repeating namespace on each child.
- **Aliases:** short and long tags are the same element; parsers should normalize to a canonical name (dream uses short).
- **Selectors:** `select="api"` on services / pdbs is a dream shorthand for app/workload label matching; exact label keys are a runtime concern.
- **Subjects:** `subject="sa:name"` and `subject="sa:name:namespace"` compact ServiceAccount subjects for bindings.
- **Images:** always opaque strings. Proxying pulls through a Worker is outside this DSL.
- **Manifests:** preferred for IngressClass, Certificates, and any CRD not given a first-class tag.

---

## TypeScript package

See `spec/`:

- `src/elements.ts` — attribute interfaces, `UnkubeTagAliases`, `HTMLElementTagNameMap`, `JSX.IntrinsicElements` (short + long)
- `src/nesting.ts` — allowed-children types (aliases interchangeable)
- `src/example.tsx` — typed recreation of the dream checkout cluster (+ long-form smoke)
- `npm run typecheck` — strict `tsc --noEmit`

---

## Non-goals (this revision)

- Custom element class implementations / connectedCallback behavior
- k3s / wasm / browser runtime
- Image build pipelines
- Registry proxy Worker API
