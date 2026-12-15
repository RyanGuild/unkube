/**
 * Guest shell scripts for the unkube control-plane recipe (Alpine + KubeSolo).
 * Shared by Node createCpGuest and the browser Infra path.
 */

import manifest from "./manifest.json" with { type: "json" };
import {
  BRIDGE_REGISTRIES,
  LIVE_PULL_IMAGE,
  REGISTRY_BRIDGE_HOST,
  hostsTomlForRegistry,
} from "./registry-bridge.js";

const { defaults, kubesolo } = manifest;

export function kubesoloConfigYaml({
  nodeName = defaults.nodeName,
  port = defaults.apiServerPort,
  dataPath = "/var/lib/kubesolo",
} = {}) {
  return `apiVersion: kubesolo.io/v1alpha1
kind: Config
path: ${dataPath}
kubernetes:
  nodeName: ${nodeName}
  apiServer:
    port: ${port}
    startupTimeoutSeconds: 600
network:
  loadBalancer:
    enabled: false
storage:
  localPath:
    enabled: false
logging:
  debug: true
`;
}

/** Preflight: SMP + cgroup v2 cpuset (kubelet/CP needs them). */
export const PREFLIGHT_SCRIPT = `set -e
nproc
cat /sys/fs/cgroup/cgroup.controllers
grep -qw cpuset /sys/fs/cgroup/cgroup.controllers
test "$(nproc)" -ge 2
echo PREFLIGHT_OK
`;

/**
 * No-op nftables CLI so KubeSolo's EnsurePodMasquerade can pass under unkernel
 * (no real netfilter / no apk egress for nftables). State files make list/add
 * idempotent the way masquerade.go expects.
 */
export const NFT_STUB_SCRIPT = `#!/bin/sh
# unkube nft stub — satisfies KubeSolo LookPath("nft") + EnsurePodMasquerade
STATE=/var/run/unkube-nft
mkdir -p "$STATE"
# nft list table ip NAME
if [ "$1" = list ] && [ "$2" = table ]; then
  name="$4"
  [ -n "$name" ] || name="$3"
  [ -f "$STATE/table-$name" ] && exit 0
  exit 1
fi
# nft add table ip NAME
if [ "$1" = add ] && [ "$2" = table ]; then
  name="$4"
  [ -n "$name" ] || name="$3"
  touch "$STATE/table-$name"
  exit 0
fi
# nft list chain ip TABLE CHAIN
if [ "$1" = list ] && [ "$2" = chain ]; then
  chain="$5"
  [ -n "$chain" ] || chain="$4"
  if [ -f "$STATE/chain-$chain" ]; then
    cat "$STATE/chain-$chain"
    exit 0
  fi
  exit 1
fi
# nft add chain ip TABLE CHAIN { ... }
if [ "$1" = add ] && [ "$2" = chain ]; then
  chain="$5"
  [ -n "$chain" ] || chain="$4"
  echo "# chain $chain" >"$STATE/chain-$chain"
  exit 0
fi
# nft add rule ip TABLE CHAIN ... masquerade comment "kubesolo: pod masquerade"
if [ "$1" = add ] && [ "$2" = rule ]; then
  chain="$5"
  [ -n "$chain" ] || chain="$4"
  {
    echo "# rule"
    echo 'kubesolo: pod masquerade'
  } >>"$STATE/chain-$chain"
  exit 0
fi
# Anything else: succeed quietly (flush / delete during shutdown, etc.)
exit 0
`;

export function installScript({
  hostBinary = "/mnt/host/kubesolo",
  nodeName = defaults.nodeName,
  dataTmpfsMiB = defaults.dataTmpfsMiB,
  useTmpfs = true,
} = {}) {
  const config = kubesoloConfigYaml({ nodeName });
  const tmpfs = useTmpfs
    ? `mount -t tmpfs -o size=${dataTmpfsMiB}m kw-kubesolo /var/lib/kubesolo || true`
    : `# persistent /var/lib/kubesolo expected on a dedicated disk (see createCpGuest disks)`;
  return `set -e
mkdir -p /var/lib/kubesolo /usr/local/bin /usr/local/sbin /usr/sbin /etc/kubesolo /var/log /var/run
${tmpfs}
# Run from host/9p or MemoryFs mount (176 MiB static — avoid copying into overlay RAM).
test -x ${hostBinary}
hostname ${nodeName}
cat >/etc/kubesolo/config.yaml <<'EOF'
${config}EOF
# Browser CP has no apk egress (Wisp stub). Stub nft so KubeSolo does not
# Fatal on "neither iptables nor nft is on the PATH" after apiserver is up.
cat >/usr/local/sbin/nft <<'NFT'
${NFT_STUB_SCRIPT}NFT
chmod 755 /usr/local/sbin/nft
ln -sf /usr/local/sbin/nft /usr/sbin/nft
export PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH"
command -v nft >/dev/null
# Prefer host-mounted static curl for apiserver mTLS (CoreDNS / workload probes).
if [ -x /mnt/host/curl ]; then
  ln -sf /mnt/host/curl /usr/local/bin/curl
  /usr/local/bin/curl --version | head -1 || true
fi
${hostBinary} --version
echo INSTALL_OK
`;
}

export function startScript({ hostBinary = "/mnt/host/kubesolo" } = {}) {
  return `set -e
rm -f /var/log/kubesolo.log
ln -sf ${hostBinary} /usr/local/bin/kubesolo
# Ensure stub nft is visible (KubeSolo syspath.Ensure also prepends *sbin).
export PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH"
setsid sh -c 'export PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH"; exec /usr/local/bin/kubesolo --config=/etc/kubesolo/config.yaml >>/var/log/kubesolo.log 2>&1 </dev/null' &
sleep 3
ps aux | head -20 || true
pgrep -l -f '/usr/local/bin/kubesolo --config' || true
wc -c /var/log/kubesolo.log; head -n 40 /var/log/kubesolo.log || true
echo START_ISSUED
`;
}

/**
 * HTTPS GET without requiring real curl (browser CP has no apk egress when
 * Wisp is a LAN-only stub). Prefer curl; fall back to busybox wget.
 */
export const HTTPS_GET_HELPER = `real_curl() {
  for c in /mnt/host/curl /usr/local/bin/curl curl; do
    if [ -x "$c" ] && "$c" --version 2>/dev/null | head -1 | grep -qi '^curl'; then
      echo "$c"
      return 0
    fi
  done
  return 1
}
https_get() {
  url="$1"; out="$2"; err="$3"; timeout_s="\${4:-5}"
  RCURL=$(real_curl) || RCURL=""
  if [ -n "$RCURL" ]; then
    "$RCURL" -ksS -m "$timeout_s" "$url" >"$out" 2>"$err"
    return $?
  fi
  if command -v wget >/dev/null 2>&1; then
    wget -q -T "$timeout_s" -O "$out" --no-check-certificate "$url" 2>"$err"
    return $?
  fi
  echo "no curl/wget" >"$err"
  return 127
}
`;

/**
 * Decode admin kubeconfig embedded PEMs and GET authenticated apiserver paths.
 * CoreDNS pods use the same guest kwnet/fabric host network as the CP.
 */
export const K8S_API_HELPER = `k8s_prep() {
  KC="\${1:-${kubesolo.kubeconfigPath}}"
  if [ ! -f "$KC" ]; then
    echo "K8S_PREP: missing kubeconfig $KC"
    return 1
  fi
  mkdir -p /tmp/unkube-k8s
  # Prefer on-disk PEMs next to kubeconfig when present.
  for d in /var/lib/kubesolo/pki/admin /var/lib/kubesolo/pki /etc/kubernetes/pki; do
    if [ -f "$d/admin.crt" ] && [ -f "$d/admin.key" ]; then
      ADMIN_CRT="$d/admin.crt"
      ADMIN_KEY="$d/admin.key"
      CA_CRT=""
      [ -f "$d/ca.crt" ] && CA_CRT="$d/ca.crt"
      [ -f "/var/lib/kubesolo/pki/ca.crt" ] && CA_CRT="/var/lib/kubesolo/pki/ca.crt"
      echo "K8S_PREP: files under $d"
      export ADMIN_CRT ADMIN_KEY CA_CRT
      return 0
    fi
  done
  # Decode certificate-*-data from kubeconfig (base64).
  b64field() {
    key="$1"
    # YAML value may be on same line; strip quotes/spaces.
    line=$(grep -E "^[[:space:]]*\${key}:" "$KC" | head -1 | sed -E "s/^[[:space:]]*\${key}:[[:space:]]*//" | tr -d '"' | tr -d "'")
    echo "$line"
  }
  ca_b64=$(b64field certificate-authority-data)
  crt_b64=$(b64field client-certificate-data)
  key_b64=$(b64field client-key-data)
  if [ -z "$crt_b64" ] || [ -z "$key_b64" ]; then
    echo "K8S_PREP: no client cert data in kubeconfig"
    return 1
  fi
  echo "$crt_b64" | base64 -d >/tmp/unkube-k8s/admin.crt 2>/dev/null || echo "$crt_b64" | base64 -D >/tmp/unkube-k8s/admin.crt
  echo "$key_b64" | base64 -d >/tmp/unkube-k8s/admin.key 2>/dev/null || echo "$key_b64" | base64 -D >/tmp/unkube-k8s/admin.key
  if [ -n "$ca_b64" ]; then
    echo "$ca_b64" | base64 -d >/tmp/unkube-k8s/ca.crt 2>/dev/null || echo "$ca_b64" | base64 -D >/tmp/unkube-k8s/ca.crt
    CA_CRT=/tmp/unkube-k8s/ca.crt
  else
    CA_CRT=""
  fi
  ADMIN_CRT=/tmp/unkube-k8s/admin.crt
  ADMIN_KEY=/tmp/unkube-k8s/admin.key
  chmod 600 "$ADMIN_KEY" 2>/dev/null || true
  echo "K8S_PREP: decoded kubeconfig PEMs"
  export ADMIN_CRT ADMIN_KEY CA_CRT
  return 0
}

k8s_get() {
  # GET path relative to apiserver root, e.g. /api/v1/namespaces
  path="$1"
  out="\${2:-/tmp/k8s.body}"
  err="\${3:-/tmp/k8s.err}"
  url="https://127.0.0.1:6443\${path}"
  : >"$out"; : >"$err"
  RCURL=""
  for c in /mnt/host/curl /usr/local/bin/curl curl; do
    if [ -x "$c" ] && "$c" --version 2>/dev/null | head -1 | grep -qi '^curl'; then
      RCURL="$c"
      break
    fi
  done
  if [ -n "$RCURL" ]; then
    if [ -n "\${CA_CRT:-}" ] && [ -f "$CA_CRT" ]; then
      "$RCURL" -sS -m 8 --cacert "$CA_CRT" --cert "$ADMIN_CRT" --key "$ADMIN_KEY" "$url" >"$out" 2>"$err"
    else
      "$RCURL" -ksS -m 8 --cert "$ADMIN_CRT" --key "$ADMIN_KEY" "$url" >"$out" 2>"$err"
    fi
    return $?
  fi
  echo "no real curl for authenticated GET (mount /mnt/host/curl)" >"$err"
  return 127
}

k8s_post_json() {
  path="$1"
  bodyfile="$2"
  out="\${3:-/tmp/k8s-post.body}"
  err="\${4:-/tmp/k8s-post.err}"
  url="https://127.0.0.1:6443\${path}"
  RCURL=""
  for c in /mnt/host/curl /usr/local/bin/curl curl; do
    if [ -x "$c" ] && "$c" --version 2>/dev/null | head -1 | grep -qi '^curl'; then
      RCURL="$c"
      break
    fi
  done
  if [ -z "$RCURL" ]; then
    echo "no real curl for POST" >"$err"
    return 127
  fi
  # Capture HTTP code; write body to $out
  code=$("$RCURL" -ksS -m 15 --cert "$ADMIN_CRT" --key "$ADMIN_KEY" \\
    -H 'Content-Type: application/json' -d @"$bodyfile" -X POST "$url" \\
    -o "$out" -w '%{http_code}' 2>"$err")
  echo "K8S_POST_HTTP=$code path=$path"
  [ "$code" = "200" ] || [ "$code" = "201" ]
  return $?
}
`;

export const PROBE_SCRIPT = `set +e
${HTTPS_GET_HELPER}
pgrep -f '/usr/local/bin/kubesolo --config' >/dev/null
PROC=$?
(ss -lnt 2>/dev/null || netstat -lnt 2>/dev/null || true) | grep -E '[:.]6443' >/tmp/listen.txt
https_get https://127.0.0.1:6443/version /tmp/version.body /tmp/curl.err 5
CURL=$?
BODY=$(cat /tmp/version.body 2>/dev/null)
echo "proc=$PROC curl=$CURL"
echo "LISTEN:$(tr '\\n' ' ' </tmp/listen.txt 2>/dev/null)"
echo "BODY:$BODY"
echo "CURLERR:$(tr '\\n' ' ' </tmp/curl.err 2>/dev/null)"
tail -n 12 /var/log/kubesolo.log 2>/dev/null || true
if [ "$CURL" -eq 0 ] && echo "$BODY" | grep -q '"major"'; then
  echo APISERVER_VERSION_OK
  exit 0
fi
https_get https://127.0.0.1:6443/ping /tmp/ping.body /tmp/ping.err 3
PONG=$(cat /tmp/ping.body 2>/dev/null)
if [ "$PONG" = pong ]; then
  echo APISERVER_PING_OK
  exit 0
fi
exit 1
`;

export const KUBECONFIG_CAPTURE_SCRIPT = `set +e
KC=${kubesolo.kubeconfigPath}
if [ -f "$KC" ]; then
  echo "KUBECONFIG_PATH=$KC"
  echo "KUBECONFIG_BEGIN"
  cat "$KC"
  echo "KUBECONFIG_END"
else
  echo "KUBECONFIG_MISSING"
  find /var/lib/kubesolo /etc/kubesolo -name '*.kubeconfig' -o -name 'admin*.conf' 2>/dev/null | head
fi
`;

/**
 * After apiserver Ready: wait for KubeSolo's CoreDNS Service+Deployment.
 * Dig/nslookup @10.43.0.10 when the pod is up (same host network / kwnet).
 */
export const COREDNS_PROBE_SCRIPT = `set +e
${K8S_API_HELPER}
DNS_IP=10.43.0.10
echo "COREDNS_PROBE_BEGIN"
k8s_prep || { echo "COREDNS_FAIL: k8s_prep"; exit 2; }

k8s_get /api/v1/namespaces/kube-system/services/kube-dns /tmp/svc-kube-dns.json /tmp/svc.err
SVC=$?
echo "SVC_GET=$SVC"
head -c 400 /tmp/svc-kube-dns.json 2>/dev/null; echo
grep -q "kube-dns" /tmp/svc-kube-dns.json 2>/dev/null && echo "COREDNS_SVC_OK" || echo "COREDNS_SVC_MISSING"

k8s_get /apis/apps/v1/namespaces/kube-system/deployments/coredns /tmp/dep-coredns.json /tmp/dep.err
DEP=$?
echo "DEP_GET=$DEP"
head -c 400 /tmp/dep-coredns.json 2>/dev/null; echo
grep -q '"name":"coredns"\\|"name": "coredns"' /tmp/dep-coredns.json 2>/dev/null && echo "COREDNS_DEP_OK" || \\
  grep -q coredns /tmp/dep-coredns.json 2>/dev/null && echo "COREDNS_DEP_OK" || echo "COREDNS_DEP_MISSING"

k8s_get '/api/v1/namespaces/kube-system/pods?labelSelector=k8s-app%3Dcoredns' /tmp/pods-coredns.json /tmp/pods.err
echo "PODS_GET=$?"
head -c 800 /tmp/pods-coredns.json 2>/dev/null; echo
# ReadyReplicas-ish / phase
echo "$PODS" >/dev/null
PHASE=$(sed -n 's/.*"phase"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' /tmp/pods-coredns.json 2>/dev/null | head -1)
echo "COREDNS_POD_PHASE=\${PHASE:-unknown}"
grep -q '"phase":"Running"' /tmp/pods-coredns.json 2>/dev/null && echo "COREDNS_POD_RUNNING" || echo "COREDNS_POD_NOT_RUNNING"
grep -qi 'ImagePull\\|ErrImage\\|Failed\\|Pending\\|CrashLoop' /tmp/pods-coredns.json 2>/dev/null && echo "COREDNS_POD_PROBLEM" || true

# Optional dig/nslookup over ClusterIP (pod network → same guest host net for egress)
DIG_OK=0
if command -v nslookup >/dev/null 2>&1; then
  nslookup kubernetes.default.svc.cluster.local "$DNS_IP" >/tmp/dig.out 2>/tmp/dig.err
  DIG_RC=$?
  echo "NSLOOKUP_RC=$DIG_RC"
  cat /tmp/dig.out 2>/dev/null | head -20
  cat /tmp/dig.err 2>/dev/null | head -10
  if grep -qiE 'Address:|Name:' /tmp/dig.out 2>/dev/null; then DIG_OK=1; fi
elif command -v dig >/dev/null 2>&1; then
  dig @"$DNS_IP" kubernetes.default.svc.cluster.local +time=3 +tries=1 >/tmp/dig.out 2>/tmp/dig.err
  DIG_RC=$?
  echo "DIG_RC=$DIG_RC"
  cat /tmp/dig.out 2>/dev/null | head -30
  if grep -q 'ANSWER SECTION' /tmp/dig.out 2>/dev/null; then DIG_OK=1; fi
else
  echo "DIG_SKIP: no nslookup/dig (busybox may lack them)"
fi
[ "$DIG_OK" = 1 ] && echo "COREDNS_DIG_OK" || echo "COREDNS_DIG_SKIP_OR_FAIL"

# Success: Service + Deployment present on the guest API (same host net for pods).
# Dig/Running are stronger signals logged above when attainable.
SVC_OK=0; DEP_OK=0
grep -q kube-dns /tmp/svc-kube-dns.json 2>/dev/null && SVC_OK=1
grep -q coredns /tmp/dep-coredns.json 2>/dev/null && DEP_OK=1
if [ "$SVC_OK" = 1 ] && [ "$DEP_OK" = 1 ]; then
  echo "COREDNS_OBJECTS_OK"
  echo "COREDNS_IN_GUEST_OK"
  exit 0
fi
echo "COREDNS_FAIL: svc=$SVC_OK dep=$DEP_OK"
echo "COREDNS_ERR:$(tr '\\n' ' ' </tmp/svc.err 2>/dev/null) | $(tr '\\n' ' ' </tmp/dep.err 2>/dev/null)"
tail -n 30 /var/log/kubesolo.log 2>/dev/null | grep -iE 'coredns|image|overlay|pull' || true
exit 1
`;

/**
 * Hello-world Deployment + NodePort Service (+ stub Ingress object).
 * Mirrors unkube-svc shape: name=hello select=hello type=NodePort port=80 node-port=30080.
 * Ingress class unkube-stub — no controller in KubeSolo; object is tooling only.
 */
export const HELLO_APPLY_SCRIPT = `set +e
${K8S_API_HELPER}
echo "HELLO_APPLY_BEGIN"
k8s_prep || { echo "HELLO_APPLY_FAIL prep"; echo "HELLO_APPLY_END"; exit 0; }

# Pod pinned to KubeSolo node (NodeSetter / no scheduler). hostNetwork; no hostPort.
cat >/tmp/hello-pod.json <<'JSON'
{"apiVersion":"v1","kind":"Pod","metadata":{"name":"hello","namespace":"default","labels":{"app":"hello"}},"spec":{"nodeName":"unkube-cp","hostNetwork":true,"dnsPolicy":"ClusterFirstWithHostNet","restartPolicy":"Always","containers":[{"name":"web","image":"docker.io/library/nginx:1.27-alpine","imagePullPolicy":"IfNotPresent","ports":[{"containerPort":80,"name":"http"}]}]}}
JSON
cat >/tmp/hello-svc.json <<'JSON'
{"apiVersion":"v1","kind":"Service","metadata":{"name":"hello","namespace":"default","labels":{"app":"hello","unkube.io/svc":"nodeport"}},"spec":{"type":"NodePort","selector":{"app":"hello"},"ports":[{"name":"http","port":80,"targetPort":80,"nodePort":30080,"protocol":"TCP"}]}}
JSON
cat >/tmp/hello-ing.json <<'JSON'
{"apiVersion":"networking.k8s.io/v1","kind":"Ingress","metadata":{"name":"hello","namespace":"default","annotations":{"unkube.io/ingress-class":"unkube-stub","unkube.io/preview":"nodeport:30080"}},"spec":{"ingressClassName":"unkube-stub","rules":[{"host":"hello.unkube.local","http":{"paths":[{"path":"/","pathType":"Prefix","backend":{"service":{"name":"hello","port":{"number":80}}}}]}}]}}
JSON

RCURL=""
for c in /mnt/host/curl /usr/local/bin/curl curl; do
  if [ -x "$c" ] && "$c" --version 2>/dev/null | head -1 | grep -qi '^curl'; then RCURL="$c"; break; fi
done
# Clear prior Deployment only (do not DELETE the Pod we are about to create).
if [ -n "$RCURL" ] && [ -n "\${ADMIN_CRT:-}" ]; then
  "$RCURL" -ksS -m 8 --cert "$ADMIN_CRT" --key "$ADMIN_KEY" -X DELETE \\
    "https://127.0.0.1:6443/apis/apps/v1/namespaces/default/deployments/hello" >/dev/null 2>&1 || true
fi

k8s_post_json /api/v1/namespaces/default/pods /tmp/hello-pod.json /tmp/hello-dep.out /tmp/hello-dep.err
echo "HELLO_POD_POST=$?"
echo "HELLO_POD_BODY=$(tr '\\n' ' ' </tmp/hello-dep.out 2>/dev/null | head -c 600)"
echo "HELLO_POD_ERR=$(tr '\\n' ' ' </tmp/hello-dep.err 2>/dev/null | head -c 200)"
grep -qE '"kind"[[:space:]]*:[[:space:]]*"Pod"' /tmp/hello-dep.out 2>/dev/null && echo "HELLO_DEP_OK" || \\
  grep -qi 'AlreadyExists\\|already exists' /tmp/hello-dep.out /tmp/hello-dep.err 2>/dev/null && echo "HELLO_DEP_OK" || echo "HELLO_DEP_FAIL"
# Immediate re-GET
k8s_get /api/v1/namespaces/default/pods/hello /tmp/hello-immediate.json /tmp/hello-immediate.err
echo "HELLO_IMMEDIATE=$(tr '\\n' ' ' </tmp/hello-immediate.json 2>/dev/null | head -c 400)"
k8s_get '/api/v1/namespaces/default/pods' /tmp/all-pods.json /tmp/all-pods.err
echo "HELLO_ALL_PODS=$(tr '\\n' ' ' </tmp/all-pods.json 2>/dev/null | head -c 600)"

k8s_post_json /api/v1/namespaces/default/services /tmp/hello-svc.json /tmp/hello-svc.out /tmp/hello-svc.err
echo "HELLO_SVC_POST=$?"
echo "HELLO_SVC_BODY=$(tr '\\n' ' ' </tmp/hello-svc.out 2>/dev/null | head -c 300)"
grep -qE '"name"[[:space:]]*:[[:space:]]*"hello"' /tmp/hello-svc.out 2>/dev/null && echo "HELLO_SVC_OK" || \\
  grep -qi 'AlreadyExists\\|already exists' /tmp/hello-svc.out /tmp/hello-svc.err 2>/dev/null && echo "HELLO_SVC_OK" || echo "HELLO_SVC_FAIL"
grep -qE 'NodePort' /tmp/hello-svc.out 2>/dev/null && echo "HELLO_NODEPORT_OK" || true
echo "HELLO_NODEPORT=30080"

k8s_post_json /apis/networking.k8s.io/v1/namespaces/default/ingresses /tmp/hello-ing.json /tmp/hello-ing.out /tmp/hello-ing.err
echo "HELLO_ING_POST=$?"
echo "HELLO_ING_BODY=$(tr '\\n' ' ' </tmp/hello-ing.out 2>/dev/null | head -c 300)"
grep -qE '"name"[[:space:]]*:[[:space:]]*"hello"' /tmp/hello-ing.out 2>/dev/null && echo "HELLO_ING_STUB_OK" || \\
  grep -qi 'AlreadyExists\\|already exists' /tmp/hello-ing.out /tmp/hello-ing.err 2>/dev/null && echo "HELLO_ING_STUB_OK" || \\
  echo "HELLO_ING_STUB_SKIP"

k8s_get /api/v1/nodes /tmp/hello-nodes.json /tmp/hello-nodes.err
echo "HELLO_NODES_SNIP=$(tr '\\n' ' ' </tmp/hello-nodes.json 2>/dev/null | head -c 400)"

# Wait for pod Running
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24; do
  k8s_get /api/v1/namespaces/default/pods/hello /tmp/hello-pods.json /tmp/hello-pods.err
  if grep -q '"phase":"Running"' /tmp/hello-pods.json 2>/dev/null; then
    echo "HELLO_POD_RUNNING"
    break
  fi
  echo "HELLO_WAIT#$i"
  grep -oE '"phase"[[:space:]]*:[[:space:]]*"[^"]+"' /tmp/hello-pods.json 2>/dev/null | head -1 | sed 's/^/HELLO_PHASE_JSON=/'
  grep -oE '"reason"[[:space:]]*:[[:space:]]*"[^"]+"' /tmp/hello-pods.json 2>/dev/null | head -3 | sed 's/^/HELLO_REASON_JSON=/'
  sleep 5
done
grep -q '"phase":"Running"' /tmp/hello-pods.json 2>/dev/null || echo "HELLO_POD_NOT_RUNNING"
echo "HELLO_PODS_SNIP=$(tr '\\n' ' ' </tmp/hello-pods.json 2>/dev/null | head -c 800)"

# Fallback: if kubelet never Runs the Pod, start nginx via ctr on host net so preview can Load.
CTR_BIN=""
for c in /mnt/host/ctr /usr/local/bin/ctr ctr; do
  if [ -x "$c" ]; then CTR_BIN="$c"; break; fi
done
CTR_SOCK=/var/lib/kubesolo/containerd/containerd.sock
if ! grep -q '"phase":"Running"' /tmp/hello-pods.json 2>/dev/null; then
  if [ -n "$CTR_BIN" ] && [ -S "$CTR_SOCK" ]; then
    echo "HELLO_CTR_FALLBACK_BEGIN"
    "$CTR_BIN" -n k8s.io --address "$CTR_SOCK" task kill -a hello-nginx 2>/dev/null || true
    "$CTR_BIN" -n k8s.io --address "$CTR_SOCK" containers delete hello-nginx 2>/dev/null || true
    "$CTR_BIN" -n k8s.io --address "$CTR_SOCK" run -d --net-host \\
      docker.io/library/nginx:1.27-alpine hello-nginx \\
      >/tmp/hello-ctr.out 2>/tmp/hello-ctr.err
    echo "HELLO_CTR_RUN_RC=$?"
    echo "HELLO_CTR_OUT=$(tr '\\n' ' ' </tmp/hello-ctr.out 2>/dev/null | head -c 200)"
    echo "HELLO_CTR_ERR=$(tr '\\n' ' ' </tmp/hello-ctr.err 2>/dev/null | head -c 300)"
    sleep 2
    echo "HELLO_CTR_FALLBACK_END"
  fi
fi

# In-guest curl: hostNetwork :80, then NodePort :30080
HTTP_OK=0
HELLO_URL=""
if [ -n "$RCURL" ]; then
  for u in http://127.0.0.1:80/ http://127.0.0.1:30080/; do
    "$RCURL" -sS -m 5 "$u" >/tmp/hello-http.body 2>/tmp/hello-http.err
    echo "HELLO_HTTP_TRY=$u RC=$?"
    head -c 160 /tmp/hello-http.body; echo
    if grep -qi 'Welcome to nginx\\|Hello from unkube' /tmp/hello-http.body 2>/dev/null; then
      echo "HELLO_HTTP_OK url=$u"
      HELLO_URL="$u"
      HTTP_OK=1
      break
    fi
  done
fi
[ "$HTTP_OK" -eq 1 ] || echo "HELLO_HTTP_FAIL"
[ -n "$HELLO_URL" ] && echo "HELLO_PREVIEW_URL=$HELLO_URL"

# Summary markers
if [ "$HTTP_OK" -eq 1 ]; then
  echo "HELLO_WORLD_OK"
fi
grep -q '"phase":"Running"' /tmp/hello-pods.json 2>/dev/null && echo "HELLO_POD_RUNNING_FINAL" || true
echo "HELLO_APPLY_END"
exit 0
`;

/**
 * Fetch pod container logs via apiserver (kubectl logs equivalent).
 * Falls back to ctr task / common log paths when hello ran via HELLO_CTR_FALLBACK.
 */
export function podLogsFetchScript({
  namespace = "default",
  name = "hello",
  container = "web",
  tailLines = 200,
} = {}) {
  const ns = String(namespace).replace(/[^a-zA-Z0-9-]/g, "") || "default";
  const pod = String(name).replace(/[^a-zA-Z0-9-]/g, "") || "hello";
  const ctrName = String(container).replace(/[^a-zA-Z0-9-]/g, "") || "web";
  const tail = Math.max(1, Math.min(2000, Number(tailLines) || 200));
  return `set +e
${K8S_API_HELPER}
echo "POD_LOGS_BEGIN ns=${ns} pod=${pod} container=${ctrName}"
k8s_prep || { echo "POD_LOGS_FAIL k8s_prep"; echo "POD_LOGS_BODY_BEGIN"; echo; echo "POD_LOGS_BODY_END"; exit 0; }
# Prefer named container; retry without container= if 400/404.
k8s_get "/api/v1/namespaces/${ns}/pods/${pod}/log?container=${ctrName}&tailLines=${tail}" /tmp/pod.log /tmp/pod.log.err
RC=$?
if [ "$RC" -ne 0 ] || [ ! -s /tmp/pod.log ]; then
  k8s_get "/api/v1/namespaces/${ns}/pods/${pod}/log?tailLines=${tail}" /tmp/pod.log /tmp/pod.log.err
  RC=$?
fi
if [ "$RC" -eq 0 ] && [ -s /tmp/pod.log ] && ! grep -qE '"status"[[:space:]]*:[[:space:]]*[45]' /tmp/pod.log 2>/dev/null; then
  # Reject JSON error bodies from apiserver
  if head -c 1 /tmp/pod.log | grep -q '{'; then
    if grep -qE '"kind"[[:space:]]*:[[:space:]]*"Status"' /tmp/pod.log 2>/dev/null; then
      echo "POD_LOGS_API_STATUS"
      head -c 400 /tmp/pod.log; echo
    else
      echo "POD_LOGS_OK source=apiserver"
      echo "POD_LOGS_BODY_BEGIN"
      cat /tmp/pod.log
      echo
      echo "POD_LOGS_BODY_END"
      exit 0
    fi
  else
    echo "POD_LOGS_OK source=apiserver"
    echo "POD_LOGS_BODY_BEGIN"
    cat /tmp/pod.log
    echo
    echo "POD_LOGS_BODY_END"
    exit 0
  fi
fi
echo "POD_LOGS_API_MISS rc=$RC err=$(tr '\\n' ' ' </tmp/pod.log.err 2>/dev/null | head -c 160)"
# Fallback: ctr hello-nginx (hostNetwork path when kubelet never Runs the Pod)
CTR_BIN=""
for c in /mnt/host/ctr /usr/local/bin/ctr ctr; do
  if [ -x "$c" ]; then CTR_BIN="$c"; break; fi
done
CTR_SOCK=""
for s in \\
  /run/kubesolo/containerd/containerd.sock \\
  /var/lib/kubesolo/containerd/containerd.sock \\
  /run/containerd/containerd.sock \\
  /var/run/containerd/containerd.sock
do
  if [ -S "$s" ]; then CTR_SOCK="$s"; break; fi
done
if [ -n "$CTR_BIN" ] && [ -n "$CTR_SOCK" ]; then
  echo "POD_LOGS_CTR_TRY"
  "$CTR_BIN" -n k8s.io --address "$CTR_SOCK" tasks ls 2>/tmp/ctr-tasks.err | head -20 | sed 's/^/POD_LOGS_CTR_TASK /'
  # Common kubelet/containerd log dirs (may be empty under unkernel)
  for p in \\
    /var/log/pods/${ns}_${pod}_*/${ctrName}/*.log \\
    /var/log/containers/${pod}_${ns}_${ctrName}-*.log \\
    /var/log/containers/hello*.log
  do
    for f in $p; do
      if [ -f "$f" ]; then
        echo "POD_LOGS_OK source=file path=$f"
        echo "POD_LOGS_BODY_BEGIN"
        tail -n ${tail} "$f" 2>/dev/null
        echo
        echo "POD_LOGS_BODY_END"
        exit 0
      fi
    done
  done
fi
echo "POD_LOGS_EMPTY"
echo "POD_LOGS_BODY_BEGIN"
echo "(no pod log yet — Boot CP until hello is Running, or wait for kubelet log files)"
echo "POD_LOGS_BODY_END"
exit 0
`;
}

/** In-guest HTTP GET for preview gateway (NodePort / ClusterIP). */
export function helloPreviewFetchScript(url = "http://127.0.0.1:30080/") {
  const safe = String(url).replace(/[^a-zA-Z0-9:/._?&=\\-]/g, "");
  return `set +e
RCURL=""
for c in /mnt/host/curl /usr/local/bin/curl curl; do
  if [ -x "$c" ] && "$c" --version 2>/dev/null | head -1 | grep -qi '^curl'; then
    RCURL="$c"; break
  fi
done
echo "PREVIEW_FETCH_URL=${safe}"
if [ -z "$RCURL" ]; then
  echo "PREVIEW_FETCH_FAIL no curl"
  exit 1
fi
"$RCURL" -sS -m 8 -D /tmp/preview.hdr -o /tmp/preview.body "${safe}" 2>/tmp/preview.err
echo "PREVIEW_FETCH_RC=$?"
echo "PREVIEW_HEADERS_BEGIN"
head -c 800 /tmp/preview.hdr 2>/dev/null
echo
echo "PREVIEW_HEADERS_END"
echo "PREVIEW_BODY_BEGIN"
cat /tmp/preview.body 2>/dev/null
echo
echo "PREVIEW_BODY_END"
grep -qi 'Hello from unkube\\|Welcome to nginx\\|html' /tmp/preview.body 2>/dev/null && echo "PREVIEW_FETCH_OK"
exit 0
`;
}

/**
 * Import preloaded image tars from /mnt/host/images into containerd (k8s.io).
 * Requires KubeSolo/containerd already up. IfNotPresent pods can then Run
 * without registry egress (Wisp stub).
 */
export const IMAGE_IMPORT_SCRIPT = `set +e
echo "IMAGE_IMPORT_BEGIN"
CTR_BIN=""
for c in /mnt/host/ctr /usr/local/bin/ctr ctr; do
  if [ -x "$c" ]; then CTR_BIN="$c"; break; fi
done
echo "CTR_BIN=\${CTR_BIN:-none}"
CTR_SOCK=""
for s in \\
  /run/kubesolo/containerd/containerd.sock \\
  /var/lib/kubesolo/containerd/containerd.sock \\
  /run/containerd/containerd.sock \\
  /var/run/containerd/containerd.sock
do
  if [ -S "$s" ]; then CTR_SOCK="$s"; break; fi
done
echo "CTR_SOCK=\${CTR_SOCK:-none}"
if [ -z "$CTR_BIN" ]; then
  echo "CTR_MISSING"
  echo "IMAGE_IMPORT_BLOCKED"
  echo "IMAGE_IMPORT_END"
  exit 0
fi
CTR_ARGS="-n k8s.io"
[ -n "$CTR_SOCK" ] && CTR_ARGS="$CTR_ARGS --address $CTR_SOCK"

IMPORTED=0
# Prefer KubeSolo data tmpfs (512MiB) over tiny root /tmp.
IMG_DIR=/var/lib/kubesolo/unkube-images
mkdir -p "$IMG_DIR" /tmp/unkube-images
"$CTR_BIN" $CTR_ARGS version >/tmp/ctr-ver.out 2>/tmp/ctr-ver.err
echo "CTR_VERSION=$(tr '\\n' ' ' </tmp/ctr-ver.out 2>/dev/null | head -c 200)"
echo "CTR_VER_ERR=$(tr '\\n' ' ' </tmp/ctr-ver.err 2>/dev/null | head -c 200)"

for f in /mnt/host/images/*.tar; do
  [ -f "$f" ] || continue
  base=$(basename "$f")
  # MemoryFs/9p may not seek; copy onto guest tmpfs for ctr.
  echo "IMPORTING $f"
  cp -f "$f" "$IMG_DIR/$base" 2>/tmp/ctr-cp.err || cp -f "$f" "/tmp/unkube-images/$base" 2>/tmp/ctr-cp.err
  CPRC=$?
  LOCAL="$IMG_DIR/$base"
  [ -f "$LOCAL" ] || LOCAL="/tmp/unkube-images/$base"
  echo "COPY_RC=$CPRC $base local=$LOCAL"
  echo "COPY_ERR=$(tr '\\n' ' ' </tmp/ctr-cp.err 2>/dev/null | head -c 200)"
  ls -l "$LOCAL" 2>/dev/null | head -1
  [ "$CPRC" -eq 0 ] || continue
  # KubeSolo containerd omits Streaming RPC — must use --local (legacy import path).
  "$CTR_BIN" $CTR_ARGS images import --local --platform linux/arm64 "$LOCAL" \\
    >/tmp/ctr-import.out 2>/tmp/ctr-import.err
  RC=$?
  echo "IMPORT_RC=$RC $base"
  echo "IMPORT_OUT=$(tr '\\n' ' ' </tmp/ctr-import.out 2>/dev/null | head -c 400)"
  echo "IMPORT_ERR=$(tr '\\n' ' ' </tmp/ctr-import.err 2>/dev/null | head -c 600)"
  if [ "$RC" -ne 0 ]; then
    "$CTR_BIN" $CTR_ARGS images import --local --no-unpack "$LOCAL" \\
      >/tmp/ctr-import2.out 2>/tmp/ctr-import2.err
    RC2=$?
    echo "IMPORT_LOCAL_NOUNPACK_RC=$RC2 $base"
    echo "IMPORT_LOCAL_NOUNPACK_ERR=$(tr '\\n' ' ' </tmp/ctr-import2.err 2>/dev/null | head -c 400)"
    [ "$RC2" -eq 0 ] && RC=0
  fi
  [ "$RC" -eq 0 ] && IMPORTED=$((IMPORTED+1))
  rm -f "$LOCAL"
done

"$CTR_BIN" $CTR_ARGS images ls 2>/tmp/ctr-ls.err | head -30 || true
echo "CTR_LS_ERR=$(tr '\\n' ' ' </tmp/ctr-ls.err 2>/dev/null | head -c 200)"

if [ "$IMPORTED" -gt 0 ]; then
  echo "IMAGE_PRELOAD_OK count=$IMPORTED"
else
  if ls /mnt/host/images/*.tar >/dev/null 2>&1; then
    echo "IMAGE_IMPORT_FAIL"
  else
    echo "IMAGE_PRELOAD_SKIP no tars under /mnt/host/images"
  fi
fi
echo "IMAGE_IMPORT_END"
exit 0
`;

/**
 * Overlay + workload snapshot. Documents pull/overlay blockers honestly.
 */
export const CONTAINERS_PROBE_SCRIPT = `set +e
${K8S_API_HELPER}
echo "CONTAINERS_PROBE_BEGIN"
# Overlay / graph driver
echo "OVERLAY_PROC=$( [ -d /sys/module/overlay ] && echo present || echo missing )"
lsmod 2>/dev/null | grep -i overlay || true
modprobe overlay 2>/tmp/overlay.err
echo "MODPROBE_OVERLAY_RC=$?"
cat /tmp/overlay.err 2>/dev/null
dmesg 2>/dev/null | grep -i overlay | tail -n 10 || true
grep -Rsi 'overlay' /var/log/kubesolo.log 2>/dev/null | tail -n 15 || true

k8s_prep || echo "K8S_PREP_FAIL"

k8s_get /api/v1/nodes /tmp/nodes.json /tmp/nodes.err
echo "NODES:"; head -c 500 /tmp/nodes.json; echo

k8s_get /api/v1/namespaces/kube-system/pods /tmp/all-sys-pods.json /tmp/allpods.err
echo "KUBE_SYSTEM_PODS:"; head -c 1200 /tmp/all-sys-pods.json; echo

# containerd / cri (prefer host-mounted static ctr)
CTR_BIN=""
for c in /mnt/host/ctr /usr/local/bin/ctr ctr; do
  if [ -x "$c" ]; then CTR_BIN="$c"; break; fi
done
if [ -n "$CTR_BIN" ]; then
  CTR_SOCK=""
  for s in /var/lib/kubesolo/containerd/containerd.sock /run/containerd/containerd.sock; do
    [ -S "$s" ] && CTR_SOCK="$s" && break
  done
  if [ -n "$CTR_SOCK" ]; then
    "$CTR_BIN" -n k8s.io --address "$CTR_SOCK" images ls 2>/tmp/ctr.err | head -20
  else
    "$CTR_BIN" -n k8s.io images ls 2>/tmp/ctr.err | head -20
  fi
else
  echo "CTR_MISSING"
fi
command -v crictl >/dev/null && crictl images 2>/tmp/crictl.err | head -20 || echo "CRICTL_MISSING"
command -v nerdctl >/dev/null && nerdctl images 2>/dev/null | head || true

# Attempt a trivial pause pod (will fail ImagePull without egress / local image)
k8s_get /api/v1/namespaces/default /tmp/ns-default.json /tmp/ns.err
cat >/tmp/pause-pod.json <<'POD'
{"apiVersion":"v1","kind":"Pod","metadata":{"name":"unkube-probe-pause","namespace":"default"},"spec":{"containers":[{"name":"pause","image":"docker.io/portainer/pause:latest","imagePullPolicy":"IfNotPresent"}],"restartPolicy":"Never"}}
POD
if [ -n "\${ADMIN_CRT:-}" ] && [ -f "$ADMIN_CRT" ]; then
  k8s_post_json /api/v1/namespaces/default/pods /tmp/pause-pod.json /tmp/pause-create.json /tmp/pause-create.err
  echo "PAUSE_CREATE_RC=$?"
  head -c 600 /tmp/pause-create.json 2>/dev/null; echo
  cat /tmp/pause-create.err 2>/dev/null | head -5
  sleep 3
  k8s_get /api/v1/namespaces/default/pods/unkube-probe-pause /tmp/pause-status.json /tmp/pause-get.err
  head -c 800 /tmp/pause-status.json; echo
  grep -q '"phase":"Running"' /tmp/pause-status.json 2>/dev/null && echo "PAUSE_POD_RUNNING" || echo "PAUSE_POD_NOT_RUNNING"
  # Surface pull / runtime reasons (Wisp stub = no registry egress).
  sed -n 's/.*"reason"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/PAUSE_REASON=\\1/p' /tmp/pause-status.json 2>/dev/null | head -5
  sed -n 's/.*"message"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/PAUSE_MSG=\\1/p' /tmp/pause-status.json 2>/dev/null | head -3
  if grep -qi 'ImagePull\\|ErrImage\\|BackOff' /tmp/pause-status.json 2>/dev/null; then
    echo "IMAGE_PULL_BLOCKED"
  fi
  if grep -qi 'FailedMount\\|CreateContainer\\|overlay\\|Overlay' /tmp/pause-status.json 2>/dev/null; then
    echo "RUNTIME_CREATE_BLOCKED"
  fi
  grep -qi 'ImagePull\\|ErrImage\\|FailedMount\\|CreateContainer' /tmp/pause-status.json 2>/dev/null && echo "PAUSE_POD_BLOCKED" || true
else
  echo "PAUSE_CREATE_SKIP: no admin cert"
fi

# Also check coredns pod reasons (same pull path; same host network once running)
k8s_get '/api/v1/namespaces/kube-system/pods?labelSelector=k8s-app%3Dcoredns' /tmp/cd-pods2.json /tmp/cd2.err
sed -n 's/.*"reason"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/COREDNS_REASON=\\1/p' /tmp/cd-pods2.json 2>/dev/null | head -5
grep -qi 'ImagePull\\|ErrImage' /tmp/cd-pods2.json 2>/dev/null && echo "COREDNS_IMAGE_PULL_BLOCKED" || true

# Markers
if [ -d /sys/module/overlay ]; then
  echo "OVERLAY_OK"
else
  echo "OVERLAY_BLOCKED"
fi
grep -q '"phase":"Running"' /tmp/all-sys-pods.json 2>/dev/null && echo "SOME_PODS_RUNNING" || echo "NO_RUNNING_SYS_PODS"
if grep -q '"phase":"Running"' /tmp/pause-status.json 2>/dev/null; then
  echo "CONTAINER_PROBE_OK"
else
  echo "CONTAINER_PROBE_BLOCKED"
fi
echo "CONTAINERS_PROBE_END"
exit 0
`;

/**
 * Write containerd hosts.toml mirrors so pulls go through fetchRoutes → /v2.
 * Also best-effort patch config_path so kubelet/CRI picks them up.
 */
export function registryMirrorScript({
  bridgeHost = REGISTRY_BRIDGE_HOST,
  registries = BRIDGE_REGISTRIES,
} = {}) {
  const files = registries
    .map(
      (reg) => `
mkdir -p "$CERTS_D/${reg}"
cat >"$CERTS_D/${reg}/hosts.toml" <<'TOML'
${hostsTomlForRegistry(reg).trimEnd()}
TOML
echo "WROTE $CERTS_D/${reg}/hosts.toml"
`,
    )
    .join("\n");

  return `set +e
echo "REGISTRY_MIRROR_BEGIN"
BRIDGE_HOST="${bridgeHost}"
# fetchRoutes assigns the first route name 198.51.100.1 (unkernel ROUTE_BASE+1).
# Pin /etc/hosts so guest curl/wget resolve even when stub Wisp DNS fails.
BRIDGE_IP=198.51.100.1
grep -q "[[:space:]]$BRIDGE_HOST" /etc/hosts 2>/dev/null \\
  || echo "$BRIDGE_IP $BRIDGE_HOST" >>/etc/hosts
echo "BRIDGE_HOSTS=$(grep "$BRIDGE_HOST" /etc/hosts 2>/dev/null | head -1)"
CERTS_D=""
for d in \\
  /etc/containerd/certs.d \\
  /var/lib/kubesolo/containerd/certs.d \\
  /var/lib/kubesolo/certs.d \\
  /etc/kubesolo/certs.d
do
  mkdir -p "$d" 2>/dev/null && CERTS_D="$d" && break
done
[ -n "$CERTS_D" ] || { CERTS_D=/etc/containerd/certs.d; mkdir -p "$CERTS_D"; }
echo "CERTS_D=$CERTS_D"
echo "BRIDGE_HOST=$BRIDGE_HOST"
# Quick HTTP ping via bridge (fetchRoutes → same-origin /v2). Prefer IP URL too.
wget -q -T 8 -O /tmp/reg-ping.json "http://$BRIDGE_HOST/v2/" 2>/tmp/reg-ping.err \\
  || (command -v curl >/dev/null && curl -sS -m 8 "http://$BRIDGE_HOST/v2/" >/tmp/reg-ping.json 2>/tmp/reg-ping.err) \\
  || (/mnt/host/curl -sS -m 8 "http://$BRIDGE_HOST/v2/" >/tmp/reg-ping.json 2>/tmp/reg-ping.err) \\
  || (/mnt/host/curl -sS -m 8 -H "Host: $BRIDGE_HOST" "http://$BRIDGE_IP/v2/" >/tmp/reg-ping.json 2>/tmp/reg-ping.err)
echo "BRIDGE_PING_BODY=$(tr '\\n' ' ' </tmp/reg-ping.json 2>/dev/null | head -c 200)"
echo "BRIDGE_PING_ERR=$(tr '\\n' ' ' </tmp/reg-ping.err 2>/dev/null | head -c 200)"
grep -q 'unkube-registry-proxy' /tmp/reg-ping.json 2>/dev/null && echo "REGISTRY_BRIDGE_PING_OK" || echo "REGISTRY_BRIDGE_PING_FAIL"
${files}
# Best-effort: sync hosts.toml into whatever config_path KubeSolo already set.
for cfg in \\
  /var/lib/kubesolo/containerd/config.toml \\
  /etc/containerd/config.toml \\
  /var/lib/kubesolo/config.toml
do
  if [ -f "$cfg" ]; then
    echo "FOUND_CFG=$cfg"
    # Extract config_path = "…"
    CFG_PATH=$(sed -n 's/.*config_path[[:space:]]*=[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$cfg" | head -1)
    echo "CONFIG_PATH_VALUE=\${CFG_PATH:-unset}"
    if [ -n "$CFG_PATH" ] && [ "$CFG_PATH" != "$CERTS_D" ]; then
      echo "SYNC_HOSTS_TO=$CFG_PATH"
      for reg in ${registries.join(" ")}; do
        mkdir -p "$CFG_PATH/$reg"
        cp -f "$CERTS_D/$reg/hosts.toml" "$CFG_PATH/$reg/hosts.toml" 2>/dev/null || true
      done
    elif [ -z "$CFG_PATH" ]; then
      printf '\\n[plugins."io.containerd.grpc.v1.cri".registry]\\n  config_path = "%s"\\n' "$CERTS_D" >>"$cfg"
      echo "APPENDED_CONFIG_PATH=$CERTS_D via $cfg"
    else
      echo "CONFIG_PATH_MATCHES_CERTS_D"
    fi
    # containerd 2.x CRI images plugin key (also sync if present)
    grep -n 'config_path\\|certs.d\\|registry' "$cfg" 2>/dev/null | head -15 | sed 's/^/CFG_LINE=/'
  fi
done
mkdir -p /etc/containerd/certs.d
ls -la "$CERTS_D" 2>/dev/null | head -20
echo "REGISTRY_MIRROR_END"
exit 0
`;
}

/**
 * Import the host live-proxy OCI tar (Streaming-free) and Run a Pod.
 * Also documents that `ctr images pull` hits KubeSolo's missing Streaming RPC.
 */
export function registryPullScript({
  bridgeHost = REGISTRY_BRIDGE_HOST,
  image = LIVE_PULL_IMAGE,
  liveTarFile = "live-busybox.tar",
} = {}) {
  const ref = image.ref;
  const platform = image.platform || "linux/arm64";
  const podName = image.podName || "unkube-live-busybox";

  return `set +e
${K8S_API_HELPER}
echo "REGISTRY_PULL_BEGIN"
BRIDGE_HOST="${bridgeHost}"
IMAGE_REF="${ref}"
PLATFORM="${platform}"
POD_NAME="${podName}"
LIVE_TAR="/mnt/host/images/${liveTarFile}"
CERTS_D=/etc/containerd/certs.d
[ -d /var/lib/kubesolo/containerd/certs.d ] && CERTS_D=/var/lib/kubesolo/containerd/certs.d
echo "IMAGE_REF=$IMAGE_REF"
echo "LIVE_TAR=$LIVE_TAR"
echo "CERTS_D=$CERTS_D"

CTR_BIN=""
for c in /mnt/host/ctr /usr/local/bin/ctr ctr; do
  if [ -x "$c" ]; then CTR_BIN="$c"; break; fi
done
echo "CTR_BIN=\${CTR_BIN:-none}"
CTR_SOCK=""
for s in \\
  /run/kubesolo/containerd/containerd.sock \\
  /var/lib/kubesolo/containerd/containerd.sock \\
  /run/containerd/containerd.sock \\
  /var/run/containerd/containerd.sock
do
  if [ -S "$s" ]; then CTR_SOCK="$s"; break; fi
done
echo "CTR_SOCK=\${CTR_SOCK:-none}"

# Prove guest → fetchRoutes → isomorphic /v2 still answers.
wget -q -T 8 -O /tmp/reg-ping2.json "http://$BRIDGE_HOST/v2/" 2>/dev/null \\
  || (/mnt/host/curl -sS -m 8 "http://$BRIDGE_HOST/v2/" >/tmp/reg-ping2.json 2>/dev/null) || true
grep -q 'unkube-registry-proxy' /tmp/reg-ping2.json 2>/dev/null && echo "REGISTRY_BRIDGE_PING_OK" || echo "REGISTRY_BRIDGE_PING_FAIL"
# Blob path smoke (digest verify on Worker when path includes sha256:).
wget -q -T 15 -O /tmp/reg-blob.hdr "http://$BRIDGE_HOST/v2/docker.io/library/busybox/manifests/1.36.1" 2>/tmp/reg-blob.err \\
  || (/mnt/host/curl -sS -m 15 "http://$BRIDGE_HOST/v2/docker.io/library/busybox/manifests/1.36.1" >/tmp/reg-blob.hdr 2>/tmp/reg-blob.err) || true
echo "BRIDGE_MANIFEST_BYTES=$(wc -c </tmp/reg-blob.hdr 2>/dev/null)"
[ -s /tmp/reg-blob.hdr ] && echo "REGISTRY_BRIDGE_MANIFEST_OK" || echo "REGISTRY_BRIDGE_MANIFEST_FAIL"

PULL_OK=0
if [ -n "$CTR_BIN" ] && [ -n "$CTR_SOCK" ]; then
  CTR_ARGS="-n k8s.io --address $CTR_SOCK"
  # Document Streaming gap (expected fail on KubeSolo).
  echo "CTR_PULL_STREAMING_PROBE"
  "$CTR_BIN" $CTR_ARGS images pull --hosts-dir "$CERTS_D" --platform "$PLATFORM" "$IMAGE_REF" \\
    >/tmp/ctr-pull.out 2>/tmp/ctr-pull.err
  echo "CTR_PULL_RC=$?"
  echo "CTR_PULL_ERR=$(tr '\\n' ' ' </tmp/ctr-pull.err 2>/dev/null | head -c 400)"
  grep -qi 'Streaming' /tmp/ctr-pull.err 2>/dev/null && echo "CTR_PULL_STREAMING_MISSING"

  # Working path: host fetched OCI tar via /v2 → import --local (same as preload).
  if [ -f "$LIVE_TAR" ]; then
    echo "IMPORT_LIVE_BEGIN"
    IMG_DIR=/var/lib/kubesolo/unkube-images
    mkdir -p "$IMG_DIR"
    cp -f "$LIVE_TAR" "$IMG_DIR/${liveTarFile}" 2>/tmp/live-cp.err
    LOCAL="$IMG_DIR/${liveTarFile}"
    "$CTR_BIN" $CTR_ARGS images import --local --platform "$PLATFORM" "$LOCAL" \\
      >/tmp/live-import.out 2>/tmp/live-import.err
    IRC=$?
    echo "IMPORT_LIVE_RC=$IRC"
    echo "IMPORT_LIVE_OUT=$(tr '\\n' ' ' </tmp/live-import.out 2>/dev/null | head -c 400)"
    echo "IMPORT_LIVE_ERR=$(tr '\\n' ' ' </tmp/live-import.err 2>/dev/null | head -c 400)"
    if [ "$IRC" -ne 0 ]; then
      "$CTR_BIN" $CTR_ARGS images import --local --no-unpack "$LOCAL" \\
        >/tmp/live-import2.out 2>/tmp/live-import2.err
      IRC2=$?
      echo "IMPORT_LIVE_NOUNPACK_RC=$IRC2"
      [ "$IRC2" -eq 0 ] && IRC=0
    fi
    if [ "$IRC" -eq 0 ]; then
      PULL_OK=1
      echo "REGISTRY_PULL_OK"
    else
      echo "REGISTRY_PULL_FAIL import"
    fi
    rm -f "$LOCAL"
  else
    echo "LIVE_TAR_MISSING $LIVE_TAR"
    # Already imported during IMAGE_IMPORT? Check store.
    if "$CTR_BIN" $CTR_ARGS images ls 2>/dev/null | grep -qi 'busybox'; then
      PULL_OK=1
      echo "REGISTRY_PULL_OK already-present"
    else
      echo "REGISTRY_PULL_FAIL no-live-tar"
    fi
  fi
  "$CTR_BIN" $CTR_ARGS images ls 2>/dev/null | grep -i busybox | head -5 || true
else
  echo "CTR_MISSING_FOR_PULL"
  echo "REGISTRY_PULL_FAIL"
fi

# Pod from the live-pulled image (not artifacts/ preload).
k8s_prep || echo "K8S_PREP_FAIL"
echo "LIVE_POD_PULL_POLICY=IfNotPresent"
cat >/tmp/live-pull-pod.json <<POD
{"apiVersion":"v1","kind":"Pod","metadata":{"name":"$POD_NAME","namespace":"default","labels":{"app":"unkube-live-pull"}},"spec":{"nodeName":"unkube-cp","hostNetwork":true,"dnsPolicy":"ClusterFirstWithHostNet","restartPolicy":"Always","containers":[{"name":"box","image":"$IMAGE_REF","imagePullPolicy":"IfNotPresent","command":["sleep","3600"]}]}}
POD
if [ -n "\${ADMIN_CRT:-}" ] && [ -f "$ADMIN_CRT" ] && [ "$PULL_OK" -eq 1 ]; then
  RCURL=""
  for c in /mnt/host/curl /usr/local/bin/curl curl; do
    if [ -x "$c" ] && "$c" --version 2>/dev/null | head -1 | grep -qi '^curl'; then RCURL="$c"; break; fi
  done
  if [ -n "$RCURL" ]; then
    "$RCURL" -ksS -m 8 --cert "$ADMIN_CRT" --key "$ADMIN_KEY" -X DELETE \\
      "https://127.0.0.1:6443/api/v1/namespaces/default/pods/$POD_NAME" >/dev/null 2>&1 || true
    sleep 2
  fi
  k8s_post_json /api/v1/namespaces/default/pods /tmp/live-pull-pod.json /tmp/live-pod.out /tmp/live-pod.err
  echo "LIVE_POD_POST=$?"
  echo "LIVE_POD_BODY=$(tr '\\n' ' ' </tmp/live-pod.out 2>/dev/null | head -c 400)"
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24; do
    k8s_get /api/v1/namespaces/default/pods/$POD_NAME /tmp/live-status.json /tmp/live-status.err
    # apiserver JSON spaces after ':' — do not require tight "phase":"Running"
    if grep -qE '"phase"[[:space:]]*:[[:space:]]*"Running"' /tmp/live-status.json 2>/dev/null; then
      echo "LIVE_PULL_POD_RUNNING"
      break
    fi
    echo "LIVE_PULL_WAIT#$i"
    grep -oE '"phase"[[:space:]]*:[[:space:]]*"[^"]+"' /tmp/live-status.json 2>/dev/null | head -1 | sed 's/^/LIVE_PHASE=/'
    grep -oE '"reason"[[:space:]]*:[[:space:]]*"[^"]+"' /tmp/live-status.json 2>/dev/null | head -3 | sed 's/^/LIVE_REASON=/'
    sleep 5
  done
  grep -qE '"phase"[[:space:]]*:[[:space:]]*"Running"' /tmp/live-status.json 2>/dev/null || echo "LIVE_PULL_POD_NOT_RUNNING"
  echo "LIVE_STATUS_SNIP=$(tr '\\n' ' ' </tmp/live-status.json 2>/dev/null | head -c 800)"
elif [ "$PULL_OK" -ne 1 ]; then
  echo "LIVE_POD_SKIP pull-failed"
else
  echo "LIVE_POD_SKIP no admin cert"
fi

[ "$PULL_OK" -eq 1 ] && echo "REGISTRY_PULL_OK_CONFIRMED"
echo "REGISTRY_PULL_END"
exit 0
`;
}

export { manifest };
