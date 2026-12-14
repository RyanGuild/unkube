/**
 * Attribute interfaces + DOM / JSX augmentations for unkube-* custom elements.
 * Light DOM only; no runtime. Image attrs are opaque string refs (no build).
 */

/** HTML boolean: present / empty string = true; omitted = false. */
export type BooleanAttr = boolean | "";

/** Shared HTML attribute bag for custom elements in JSX. */
export type UnkubeBaseAttrs = {
  children?: unknown;
  class?: string;
  className?: string;
  id?: string;
  title?: string;
  key?: string | number;
  ref?: unknown;
  style?: string | Record<string, string | number>;
};

// —— Cluster / topology ——

export interface UnkubeClusterAttrs extends UnkubeBaseAttrs {
  name?: string;
  cpus?: string | number;
  memory?: string | number;
  /** Presence / "" = start when connected. */
  autostart?: BooleanAttr;
}

export interface UnkubeNodeAttrs extends UnkubeBaseAttrs {
  role?: string;
}

export interface UnkubeNsAttrs extends UnkubeBaseAttrs {
  name?: string;
}

// —— RBAC ——

export interface UnkubeSaAttrs extends UnkubeBaseAttrs {
  name?: string;
}

export interface UnkubeRoleAttrs extends UnkubeBaseAttrs {
  name?: string;
}

export interface UnkubeClusterRoleAttrs extends UnkubeBaseAttrs {
  name?: string;
}

export interface UnkubeRuleAttrs extends UnkubeBaseAttrs {
  /** Comma-separated; empty string = core group. */
  "api-groups"?: string;
  resources?: string;
  verbs?: string;
}

export interface UnkubeRoleBindingAttrs extends UnkubeBaseAttrs {
  name?: string;
  role?: string;
  /** e.g. `sa:checkout-api` or `sa:prometheus:observability`. */
  subject?: string;
}

export interface UnkubeClusterRoleBindingAttrs extends UnkubeBaseAttrs {
  name?: string;
  role?: string;
  subject?: string;
}

// —— Storage class ——

export interface UnkubeScAttrs extends UnkubeBaseAttrs {
  name?: string;
  provisioner?: string;
  default?: BooleanAttr;
}

// —— Config / secrets ——

export type ConfigMapContentType = "env" | "yaml" | (string & {});

export interface UnkubeCmAttrs extends UnkubeBaseAttrs {
  name?: string;
  type?: ConfigMapContentType;
  /** Data key when type is yaml. */
  key?: string;
}

export interface UnkubeSecretAttrs extends UnkubeBaseAttrs {
  name?: string;
  /** Secret `.type`, e.g. Opaque, kubernetes.io/dockerconfigjson. */
  type?: string;
  /** External ref, e.g. ci://dockerconfig. */
  from?: string;
}

// —— Workloads ——

export interface UnkubeWorkloadBaseAttrs extends UnkubeBaseAttrs {
  name?: string;
  /** Opaque image reference (tag or digest). No Dockerfile/build in-DSL. */
  image?: string;
  port?: string | number;
  sa?: string;
}

export interface UnkubeDeployAttrs extends UnkubeWorkloadBaseAttrs {
  replicas?: string | number;
}

export interface UnkubeStsAttrs extends UnkubeWorkloadBaseAttrs {
  replicas?: string | number;
  "service-name"?: string;
}

export interface UnkubeDsAttrs extends UnkubeWorkloadBaseAttrs {}

export interface UnkubeJobAttrs extends UnkubeWorkloadBaseAttrs {
  "restart-policy"?: string;
}

export interface UnkubeCjAttrs extends UnkubeWorkloadBaseAttrs {
  schedule?: string;
}

// —— Workload children ——

export interface UnkubeEnvAttrs extends UnkubeBaseAttrs {
  name?: string;
  value?: string;
  "from-cm"?: string;
  "from-secret"?: string;
}

export type ProbeType = "readiness" | "liveness" | "startup" | (string & {});

export interface UnkubeProbeAttrs extends UnkubeBaseAttrs {
  type?: ProbeType;
  path?: string;
  port?: string | number;
}

export interface UnkubeResourcesAttrs extends UnkubeBaseAttrs {
  cpu?: string;
  memory?: string;
  "cpu-limit"?: string;
  "memory-limit"?: string;
}

export interface UnkubeVolumeAttrs extends UnkubeBaseAttrs {
  name?: string;
  "empty-dir"?: BooleanAttr;
}

export interface UnkubeMountAttrs extends UnkubeBaseAttrs {
  name?: string;
  path?: string;
  "host-path"?: string;
  "read-only"?: BooleanAttr;
}

export interface UnkubeCmMountAttrs extends UnkubeBaseAttrs {
  name?: string;
  path?: string;
}

export interface UnkubeTolerationAttrs extends UnkubeBaseAttrs {
  key?: string;
  operator?: string;
  value?: string;
  effect?: string;
}

export interface UnkubeCmdAttrs extends UnkubeBaseAttrs {}
export interface UnkubeArgAttrs extends UnkubeBaseAttrs {}

// —— Networking ——

export interface UnkubeSvcAttrs extends UnkubeBaseAttrs {
  name?: string;
  select?: string;
  port?: string | number;
  type?: string;
  "node-port"?: string | number;
  "cluster-ip"?: string;
}

export interface UnkubeIngAttrs extends UnkubeBaseAttrs {
  name?: string;
  class?: string;
}

export interface UnkubeHostAttrs extends UnkubeBaseAttrs {
  name?: string;
}

export interface UnkubePathAttrs extends UnkubeBaseAttrs {
  path?: string;
  service?: string;
  port?: string | number;
}

export interface UnkubeTlsAttrs extends UnkubeBaseAttrs {
  secret?: string;
  hosts?: string;
}

export interface UnkubeNetpolAttrs extends UnkubeBaseAttrs {
  name?: string;
  pod?: string;
}

export interface UnkubeAllowAttrs extends UnkubeBaseAttrs {
  "from-pod"?: string;
  "from-ns"?: string;
  ports?: string;
}

// —— Scaling / disruption / quotas ——

export interface UnkubeHpaAttrs extends UnkubeBaseAttrs {
  name?: string;
  /** e.g. deploy/api */
  target?: string;
  min?: string | number;
  max?: string | number;
  cpu?: string | number;
}

export interface UnkubePdbAttrs extends UnkubeBaseAttrs {
  name?: string;
  select?: string;
  "min-available"?: string | number;
}

export interface UnkubeLimitRangeAttrs extends UnkubeBaseAttrs {
  name?: string;
  "default-cpu"?: string;
  "default-memory"?: string;
  "default-request-cpu"?: string;
  "default-request-memory"?: string;
}

export interface UnkubeQuotaAttrs extends UnkubeBaseAttrs {
  name?: string;
  "requests-cpu"?: string;
  "requests-memory"?: string;
  pods?: string | number;
}

export interface UnkubePvcAttrs extends UnkubeBaseAttrs {
  name?: string;
  size?: string;
  "access-modes"?: string;
  "storage-class"?: string;
  /** Mount path when nested under StatefulSet. */
  mount?: string;
}

export interface UnkubeManifestAttrs extends UnkubeBaseAttrs {}

/**
 * Short ↔ long tag aliases. Both names are registered in
 * `HTMLElementTagNameMap` / `JSX.IntrinsicElements` and must share one
 * CustomElement definition / class at runtime.
 */
export const UnkubeTagAliases = {
  "unkube-ns": "unkube-namespace",
  "unkube-sa": "unkube-serviceaccount",
  "unkube-sc": "unkube-storageclass",
  "unkube-cm": "unkube-configmap",
  "unkube-cm-mount": "unkube-configmap-mount",
  "unkube-deploy": "unkube-deployment",
  "unkube-sts": "unkube-statefulset",
  "unkube-ds": "unkube-daemonset",
  "unkube-cj": "unkube-cronjob",
  "unkube-svc": "unkube-service",
  "unkube-ing": "unkube-ingress",
  "unkube-netpol": "unkube-networkpolicy",
  "unkube-hpa": "unkube-horizontalpodautoscaler",
  "unkube-pdb": "unkube-poddisruptionbudget",
  "unkube-quota": "unkube-resourcequota",
  "unkube-pvc": "unkube-persistentvolumeclaim",
} as const;

export type UnkubeShortTag = keyof typeof UnkubeTagAliases;
export type UnkubeLongTag = (typeof UnkubeTagAliases)[UnkubeShortTag];

/** Canonical (short) tag names used in dream-cluster.html. */
export type UnkubeCanonicalTagName =
  | "unkube-cluster"
  | "unkube-node"
  | "unkube-ns"
  | "unkube-sa"
  | "unkube-role"
  | "unkube-clusterrole"
  | "unkube-rule"
  | "unkube-rolebinding"
  | "unkube-clusterrolebinding"
  | "unkube-sc"
  | "unkube-cm"
  | "unkube-secret"
  | "unkube-deploy"
  | "unkube-sts"
  | "unkube-ds"
  | "unkube-job"
  | "unkube-cj"
  | "unkube-env"
  | "unkube-probe"
  | "unkube-resources"
  | "unkube-volume"
  | "unkube-mount"
  | "unkube-cm-mount"
  | "unkube-toleration"
  | "unkube-cmd"
  | "unkube-arg"
  | "unkube-svc"
  | "unkube-ing"
  | "unkube-host"
  | "unkube-path"
  | "unkube-tls"
  | "unkube-netpol"
  | "unkube-allow"
  | "unkube-hpa"
  | "unkube-pdb"
  | "unkube-limitrange"
  | "unkube-quota"
  | "unkube-pvc"
  | "unkube-manifest";

/** All registered tag names (canonical short + long aliases). */
export type UnkubeTagName = UnkubeCanonicalTagName | UnkubeLongTag;

/** Attribute map keyed by tag name (short and long share the same attrs). */
export interface UnkubeAttributeMaps {
  "unkube-cluster": UnkubeClusterAttrs;
  "unkube-node": UnkubeNodeAttrs;
  "unkube-ns": UnkubeNsAttrs;
  "unkube-namespace": UnkubeNsAttrs;
  "unkube-sa": UnkubeSaAttrs;
  "unkube-serviceaccount": UnkubeSaAttrs;
  "unkube-role": UnkubeRoleAttrs;
  "unkube-clusterrole": UnkubeClusterRoleAttrs;
  "unkube-rule": UnkubeRuleAttrs;
  "unkube-rolebinding": UnkubeRoleBindingAttrs;
  "unkube-clusterrolebinding": UnkubeClusterRoleBindingAttrs;
  "unkube-sc": UnkubeScAttrs;
  "unkube-storageclass": UnkubeScAttrs;
  "unkube-cm": UnkubeCmAttrs;
  "unkube-configmap": UnkubeCmAttrs;
  "unkube-secret": UnkubeSecretAttrs;
  "unkube-deploy": UnkubeDeployAttrs;
  "unkube-deployment": UnkubeDeployAttrs;
  "unkube-sts": UnkubeStsAttrs;
  "unkube-statefulset": UnkubeStsAttrs;
  "unkube-ds": UnkubeDsAttrs;
  "unkube-daemonset": UnkubeDsAttrs;
  "unkube-job": UnkubeJobAttrs;
  "unkube-cj": UnkubeCjAttrs;
  "unkube-cronjob": UnkubeCjAttrs;
  "unkube-env": UnkubeEnvAttrs;
  "unkube-probe": UnkubeProbeAttrs;
  "unkube-resources": UnkubeResourcesAttrs;
  "unkube-volume": UnkubeVolumeAttrs;
  "unkube-mount": UnkubeMountAttrs;
  "unkube-cm-mount": UnkubeCmMountAttrs;
  "unkube-configmap-mount": UnkubeCmMountAttrs;
  "unkube-toleration": UnkubeTolerationAttrs;
  "unkube-cmd": UnkubeCmdAttrs;
  "unkube-arg": UnkubeArgAttrs;
  "unkube-svc": UnkubeSvcAttrs;
  "unkube-service": UnkubeSvcAttrs;
  "unkube-ing": UnkubeIngAttrs;
  "unkube-ingress": UnkubeIngAttrs;
  "unkube-host": UnkubeHostAttrs;
  "unkube-path": UnkubePathAttrs;
  "unkube-tls": UnkubeTlsAttrs;
  "unkube-netpol": UnkubeNetpolAttrs;
  "unkube-networkpolicy": UnkubeNetpolAttrs;
  "unkube-allow": UnkubeAllowAttrs;
  "unkube-hpa": UnkubeHpaAttrs;
  "unkube-horizontalpodautoscaler": UnkubeHpaAttrs;
  "unkube-pdb": UnkubePdbAttrs;
  "unkube-poddisruptionbudget": UnkubePdbAttrs;
  "unkube-limitrange": UnkubeLimitRangeAttrs;
  "unkube-quota": UnkubeQuotaAttrs;
  "unkube-resourcequota": UnkubeQuotaAttrs;
  "unkube-pvc": UnkubePvcAttrs;
  "unkube-persistentvolumeclaim": UnkubePvcAttrs;
  "unkube-manifest": UnkubeManifestAttrs;
}

declare global {
  interface HTMLElementTagNameMap {
    "unkube-cluster": HTMLElement;
    "unkube-node": HTMLElement;
    "unkube-ns": HTMLElement;
    "unkube-namespace": HTMLElement;
    "unkube-sa": HTMLElement;
    "unkube-serviceaccount": HTMLElement;
    "unkube-role": HTMLElement;
    "unkube-clusterrole": HTMLElement;
    "unkube-rule": HTMLElement;
    "unkube-rolebinding": HTMLElement;
    "unkube-clusterrolebinding": HTMLElement;
    "unkube-sc": HTMLElement;
    "unkube-storageclass": HTMLElement;
    "unkube-cm": HTMLElement;
    "unkube-configmap": HTMLElement;
    "unkube-secret": HTMLElement;
    "unkube-deploy": HTMLElement;
    "unkube-deployment": HTMLElement;
    "unkube-sts": HTMLElement;
    "unkube-statefulset": HTMLElement;
    "unkube-ds": HTMLElement;
    "unkube-daemonset": HTMLElement;
    "unkube-job": HTMLElement;
    "unkube-cj": HTMLElement;
    "unkube-cronjob": HTMLElement;
    "unkube-env": HTMLElement;
    "unkube-probe": HTMLElement;
    "unkube-resources": HTMLElement;
    "unkube-volume": HTMLElement;
    "unkube-mount": HTMLElement;
    "unkube-cm-mount": HTMLElement;
    "unkube-configmap-mount": HTMLElement;
    "unkube-toleration": HTMLElement;
    "unkube-cmd": HTMLElement;
    "unkube-arg": HTMLElement;
    "unkube-svc": HTMLElement;
    "unkube-service": HTMLElement;
    "unkube-ing": HTMLElement;
    "unkube-ingress": HTMLElement;
    "unkube-host": HTMLElement;
    "unkube-path": HTMLElement;
    "unkube-tls": HTMLElement;
    "unkube-netpol": HTMLElement;
    "unkube-networkpolicy": HTMLElement;
    "unkube-allow": HTMLElement;
    "unkube-hpa": HTMLElement;
    "unkube-horizontalpodautoscaler": HTMLElement;
    "unkube-pdb": HTMLElement;
    "unkube-poddisruptionbudget": HTMLElement;
    "unkube-limitrange": HTMLElement;
    "unkube-quota": HTMLElement;
    "unkube-resourcequota": HTMLElement;
    "unkube-pvc": HTMLElement;
    "unkube-persistentvolumeclaim": HTMLElement;
    "unkube-manifest": HTMLElement;
  }

  namespace JSX {
    interface IntrinsicElements extends UnkubeAttributeMaps {}
  }
}

export {};
