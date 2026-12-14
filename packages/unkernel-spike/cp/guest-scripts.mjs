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
mkdir -p /var/lib/kubesolo /usr/local/bin /etc/kubesolo /var/log
${tmpfs}
# Run from host/9p or MemoryFs mount (176 MiB static — avoid copying into overlay RAM).
test -x ${hostBinary}
hostname ${nodeName}
cat >/etc/kubesolo/config.yaml <<'EOF'
${config}EOF
${hostBinary} --version
echo INSTALL_OK
`;
}

export function startScript({ hostBinary = "/mnt/host/kubesolo" } = {}) {
  return `set -e
rm -f /var/log/kubesolo.log
ln -sf ${hostBinary} /usr/local/bin/kubesolo
setsid sh -c 'exec /usr/local/bin/kubesolo --config=/etc/kubesolo/config.yaml >>/var/log/kubesolo.log 2>&1 </dev/null' &
sleep 3
ps aux | head -20 || true
pgrep -l -f '/usr/local/bin/kubesolo --config' || true
wc -c /var/log/kubesolo.log; head -n 40 /var/log/kubesolo.log || true
echo START_ISSUED
`;
}

export const PROBE_SCRIPT = `set +e
pgrep -f '/usr/local/bin/kubesolo --config' >/dev/null
PROC=$?
(ss -lnt 2>/dev/null || netstat -lnt 2>/dev/null || true) | grep -E '[:.]6443' >/tmp/listen.txt
BODY=$(curl -ksS -m 5 https://127.0.0.1:6443/version 2>/tmp/curl.err)
CURL=$?
echo "proc=$PROC curl=$CURL"
echo "LISTEN:$(tr '\\n' ' ' </tmp/listen.txt 2>/dev/null)"
echo "BODY:$BODY"
echo "CURLERR:$(tr '\\n' ' ' </tmp/curl.err 2>/dev/null)"
tail -n 12 /var/log/kubesolo.log 2>/dev/null || true
if [ "$CURL" -eq 0 ] && echo "$BODY" | grep -q '"major"'; then
  echo APISERVER_VERSION_OK
  exit 0
fi
PONG=$(curl -ksS -m 3 https://127.0.0.1:6443/ping 2>/dev/null)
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
