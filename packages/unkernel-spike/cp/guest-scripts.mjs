/**
 * Guest shell scripts for the unkube control-plane recipe (Alpine + KubeSolo).
 * Shared by Node createCpGuest and the browser Infra path.
 */

import manifest from "./manifest.json" with { type: "json" };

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
export const HTTPS_GET_HELPER = `https_get() {
  url="$1"; out="$2"; err="$3"; timeout_s="\${4:-5}"
  if command -v curl >/dev/null 2>&1 && curl --version 2>/dev/null | head -1 | grep -qi '^curl'; then
    curl -ksS -m "$timeout_s" "$url" >"$out" 2>"$err"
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

export { manifest };
