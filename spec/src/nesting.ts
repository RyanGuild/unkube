/**
 * Structural nesting types for unkube-* elements.
 * Encodes allowed children where practical (compile-time documentation / helpers).
 * Short and long tag aliases are interchangeable as parents and children.
 * Runtime validation is out of scope.
 */

import type { UnkubeTagName } from "./elements";

/** Cluster-scoped tags allowed as direct children of unkube-cluster. */
export type ClusterScopedChild =
  | "unkube-node"
  | "unkube-clusterrole"
  | "unkube-clusterrolebinding"
  | "unkube-sc"
  | "unkube-storageclass"
  | "unkube-ns"
  | "unkube-namespace"
  | "unkube-manifest";

/** Namespaced tags allowed as direct children of unkube-ns / unkube-namespace. */
export type NamespacedChild =
  | "unkube-sa"
  | "unkube-serviceaccount"
  | "unkube-role"
  | "unkube-rolebinding"
  | "unkube-cm"
  | "unkube-configmap"
  | "unkube-secret"
  | "unkube-deploy"
  | "unkube-deployment"
  | "unkube-sts"
  | "unkube-statefulset"
  | "unkube-ds"
  | "unkube-daemonset"
  | "unkube-job"
  | "unkube-cj"
  | "unkube-cronjob"
  | "unkube-svc"
  | "unkube-service"
  | "unkube-ing"
  | "unkube-ingress"
  | "unkube-netpol"
  | "unkube-networkpolicy"
  | "unkube-hpa"
  | "unkube-horizontalpodautoscaler"
  | "unkube-pdb"
  | "unkube-poddisruptionbudget"
  | "unkube-limitrange"
  | "unkube-quota"
  | "unkube-resourcequota"
  | "unkube-pvc"
  | "unkube-persistentvolumeclaim";

/** Helpers under deploy / sts / ds / job / cj (and long aliases). */
export type WorkloadChild =
  | "unkube-env"
  | "unkube-probe"
  | "unkube-resources"
  | "unkube-volume"
  | "unkube-mount"
  | "unkube-cm-mount"
  | "unkube-configmap-mount"
  | "unkube-cmd"
  | "unkube-arg"
  | "unkube-toleration"
  | "unkube-pvc"
  | "unkube-persistentvolumeclaim";

type WorkloadParentChildren = WorkloadChild;
type NamespaceParentChildren = NamespacedChild;
type RoleParentChildren = "unkube-rule";
type IngressParentChildren = "unkube-host" | "unkube-tls";
type NetpolParentChildren = "unkube-allow";

/** Map: parent tag → allowed child tag names (includes long-form aliases). */
export interface UnkubeChildrenMap {
  "unkube-cluster": ClusterScopedChild;
  "unkube-node": never;
  "unkube-ns": NamespaceParentChildren;
  "unkube-namespace": NamespaceParentChildren;
  "unkube-sa": never;
  "unkube-serviceaccount": never;
  "unkube-role": RoleParentChildren;
  "unkube-clusterrole": RoleParentChildren;
  "unkube-rule": never;
  "unkube-rolebinding": never;
  "unkube-clusterrolebinding": never;
  "unkube-sc": never;
  "unkube-storageclass": never;
  "unkube-cm": never;
  "unkube-configmap": never;
  "unkube-secret": never;
  "unkube-deploy": WorkloadParentChildren;
  "unkube-deployment": WorkloadParentChildren;
  "unkube-sts": WorkloadParentChildren;
  "unkube-statefulset": WorkloadParentChildren;
  "unkube-ds": WorkloadParentChildren;
  "unkube-daemonset": WorkloadParentChildren;
  "unkube-job": WorkloadParentChildren;
  "unkube-cj": WorkloadParentChildren;
  "unkube-cronjob": WorkloadParentChildren;
  "unkube-env": never;
  "unkube-probe": never;
  "unkube-resources": never;
  "unkube-volume": never;
  "unkube-mount": never;
  "unkube-cm-mount": never;
  "unkube-configmap-mount": never;
  "unkube-toleration": never;
  "unkube-cmd": never;
  "unkube-arg": never;
  "unkube-svc": never;
  "unkube-service": never;
  "unkube-ing": IngressParentChildren;
  "unkube-ingress": IngressParentChildren;
  "unkube-host": "unkube-path";
  "unkube-path": never;
  "unkube-tls": never;
  "unkube-netpol": NetpolParentChildren;
  "unkube-networkpolicy": NetpolParentChildren;
  "unkube-allow": never;
  "unkube-hpa": never;
  "unkube-horizontalpodautoscaler": never;
  "unkube-pdb": never;
  "unkube-poddisruptionbudget": never;
  "unkube-limitrange": never;
  "unkube-quota": never;
  "unkube-resourcequota": never;
  "unkube-pvc": never;
  "unkube-persistentvolumeclaim": never;
  "unkube-manifest": never;
}

export type ChildrenOf<T extends UnkubeTagName> = UnkubeChildrenMap[T];

/** Inverse: which parents may contain a given child. */
export type ParentsOf<C extends UnkubeTagName> = {
  [P in UnkubeTagName]: C extends UnkubeChildrenMap[P] ? P : never;
}[UnkubeTagName];

/** True when Child is allowed under Parent. */
export type IsAllowedChild<
  Parent extends UnkubeTagName,
  Child extends UnkubeTagName,
> = Child extends UnkubeChildrenMap[Parent] ? true : false;

/** Assert nesting at the type level. */
export type AssertChild<
  Parent extends UnkubeTagName,
  Child extends UnkubeTagName,
> = IsAllowedChild<Parent, Child> extends true ? true : never;

/** Compile-time checks: short + long aliases. */
type _DreamNestingChecks =
  | AssertChild<"unkube-cluster", "unkube-ns">
  | AssertChild<"unkube-cluster", "unkube-namespace">
  | AssertChild<"unkube-cluster", "unkube-sc">
  | AssertChild<"unkube-cluster", "unkube-storageclass">
  | AssertChild<"unkube-cluster", "unkube-clusterrole">
  | AssertChild<"unkube-cluster", "unkube-manifest">
  | AssertChild<"unkube-ns", "unkube-deploy">
  | AssertChild<"unkube-namespace", "unkube-deployment">
  | AssertChild<"unkube-ns", "unkube-sts">
  | AssertChild<"unkube-namespace", "unkube-statefulset">
  | AssertChild<"unkube-ns", "unkube-svc">
  | AssertChild<"unkube-namespace", "unkube-service">
  | AssertChild<"unkube-deploy", "unkube-env">
  | AssertChild<"unkube-deployment", "unkube-probe">
  | AssertChild<"unkube-sts", "unkube-pvc">
  | AssertChild<"unkube-statefulset", "unkube-persistentvolumeclaim">
  | AssertChild<"unkube-deploy", "unkube-cm-mount">
  | AssertChild<"unkube-deployment", "unkube-configmap-mount">
  | AssertChild<"unkube-role", "unkube-rule">
  | AssertChild<"unkube-ing", "unkube-host">
  | AssertChild<"unkube-ingress", "unkube-tls">
  | AssertChild<"unkube-host", "unkube-path">
  | AssertChild<"unkube-netpol", "unkube-allow">
  | AssertChild<"unkube-networkpolicy", "unkube-allow">;

const _nestingOk: _DreamNestingChecks = true;
void _nestingOk;
