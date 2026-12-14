/**
 * Typed recreation of docs/dream-cluster.html (checkout domain smoke).
 * Typecheck-only: no runtime custom element registration.
 * Short tags match the dream file; long-form aliases are also registered
 * (see `longFormAliasSmoke` and `UnkubeTagAliases`).
 */
import { UnkubeTagAliases } from "./elements";
import "./nesting";

/** Dream PR #482 checkout cluster — JSX shape mirrors the HTML source of truth. */
export const dreamCheckoutCluster = (
  <unkube-cluster name="pr-482-checkout" cpus="2" memory="3072" autostart>
    <unkube-node role="control-plane" />

    <unkube-clusterrole name="metrics-scrape">
      <unkube-rule
        api-groups=""
        resources="nodes,pods,services,endpoints"
        verbs="get,list,watch"
      />
    </unkube-clusterrole>
    <unkube-clusterrolebinding
      name="prometheus-scrape"
      role="metrics-scrape"
      subject="sa:prometheus:observability"
    />
    <unkube-sc name="local-path" provisioner="rancher.io/local-path" default />

    <unkube-ns name="checkout">
      <unkube-sa name="checkout-api" />
      <unkube-role name="checkout-reader">
        <unkube-rule
          api-groups=""
          resources="configmaps,secrets"
          verbs="get,list,watch"
        />
      </unkube-role>
      <unkube-rolebinding
        name="checkout-api-reader"
        role="checkout-reader"
        subject="sa:checkout-api"
      />

      <unkube-cm name="api-config" type="env">
        {`LOG_LEVEL: debug
FEATURE_FLAGS: "checkout.v2=true"
REDIS_URL: redis://redis.checkout.svc:6379`}
      </unkube-cm>
      <unkube-secret name="stripe" type="Opaque">
        {`STRIPE_KEY: sk_test_ci_only`}
      </unkube-secret>
      <unkube-secret
        name="registry-pull"
        type="kubernetes.io/dockerconfigjson"
        from="ci://dockerconfig"
      />

      <unkube-deploy
        name="api"
        replicas="3"
        image="ghcr.io/acme/checkout-api:pr-482"
        sa="checkout-api"
        port="8080"
      >
        <unkube-env from-cm="api-config" />
        <unkube-env from-secret="stripe" />
        <unkube-probe type="readiness" path="/readyz" port="8080" />
        <unkube-probe type="liveness" path="/healthz" port="8080" />
        <unkube-resources
          cpu="250m"
          memory="256Mi"
          cpu-limit="1"
          memory-limit="512Mi"
        />
        <unkube-volume name="tmp" empty-dir />
        <unkube-mount name="tmp" path="/tmp" />
      </unkube-deploy>

      <unkube-deploy
        name="web"
        replicas="2"
        image="ghcr.io/acme/checkout-web:pr-482"
        port="3000"
      >
        <unkube-env name="API_URL" value="http://api.checkout.svc:8080" />
        <unkube-probe type="readiness" path="/" port="3000" />
      </unkube-deploy>

      <unkube-sts
        name="redis"
        replicas="1"
        image="redis:7-alpine"
        port="6379"
        service-name="redis"
      >
        <unkube-pvc
          name="data"
          size="1Gi"
          access-modes="ReadWriteOnce"
          mount="/data"
        />
        <unkube-cmd>redis-server</unkube-cmd>
        <unkube-arg>--appendonly</unkube-arg>
        <unkube-arg>yes</unkube-arg>
      </unkube-sts>

      <unkube-job
        name="migrate"
        image="ghcr.io/acme/checkout-api:pr-482"
        restart-policy="OnFailure"
      >
        <unkube-cmd>/api</unkube-cmd>
        <unkube-arg>migrate</unkube-arg>
        <unkube-arg>up</unkube-arg>
        <unkube-env from-secret="stripe" />
      </unkube-job>

      <unkube-cj
        name="reconcile-orders"
        schedule="*/5 * * * *"
        image="ghcr.io/acme/checkout-api:pr-482"
      >
        <unkube-cmd>/api</unkube-cmd>
        <unkube-arg>reconcile</unkube-arg>
      </unkube-cj>

      <unkube-svc name="api" select="api" port="8080" />
      <unkube-svc
        name="web"
        select="web"
        type="NodePort"
        port="3000"
        node-port="30080"
      />
      <unkube-svc name="redis" select="redis" port="6379" cluster-ip="None" />

      <unkube-ing name="checkout" class="traefik">
        <unkube-host name="checkout.localhost">
          <unkube-path path="/" service="web" port="3000" />
          <unkube-path path="/api" service="api" port="8080" />
        </unkube-host>
        <unkube-tls secret="checkout-tls" hosts="checkout.localhost" />
      </unkube-ing>

      <unkube-netpol name="api-ingress" pod="api">
        <unkube-allow from-pod="web" ports="8080" />
        <unkube-allow from-ns="observability" ports="8080" />
      </unkube-netpol>

      <unkube-hpa name="api" target="deploy/api" min="2" max="6" cpu="70" />
      <unkube-pdb name="api" select="api" min-available="1" />
      <unkube-limitrange
        name="defaults"
        default-cpu="100m"
        default-memory="128Mi"
        default-request-cpu="50m"
        default-request-memory="64Mi"
      />
      <unkube-quota
        name="checkout"
        requests-cpu="4"
        requests-memory="4Gi"
        pods="40"
      />
      <unkube-pvc name="report-scratch" size="2Gi" storage-class="local-path" />
    </unkube-ns>

    <unkube-ns name="observability">
      <unkube-sa name="prometheus" />

      <unkube-cm name="prom-config" type="yaml" key="prometheus.yml">
        {`scrape_configs:
  - job_name: checkout-api
    kubernetes_sd_configs:
      - role: pod
        namespaces:
          names: [checkout]`}
      </unkube-cm>

      <unkube-ds name="log-agent" image="ghcr.io/acme/log-agent:1.4.2">
        <unkube-mount
          name="varlog"
          host-path="/var/log"
          path="/var/log"
          read-only
        />
        <unkube-toleration operator="Exists" effect="NoSchedule" />
      </unkube-ds>

      <unkube-deploy
        name="prometheus"
        replicas="1"
        image="prom/prometheus:v2.54.1"
        port="9090"
      >
        <unkube-cm-mount name="prom-config" path="/etc/prometheus" />
      </unkube-deploy>

      <unkube-svc
        name="prometheus"
        select="prometheus"
        type="NodePort"
        port="9090"
        node-port="30090"
      />
    </unkube-ns>

    <unkube-manifest>
      {`apiVersion: networking.k8s.io/v1
kind: IngressClass
metadata:
  name: traefik
spec:
  controller: traefik.io/ingress-controller
---
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: checkout-tls
  namespace: checkout
spec:
  secretName: checkout-tls
  dnsNames: ["checkout.localhost"]
  issuerRef:
    name: selfsigned
    kind: ClusterIssuer`}
    </unkube-manifest>
  </unkube-cluster>
);

void dreamCheckoutCluster;

/**
 * Same kinds as dream, using long-form tags only — proves IntrinsicElements
 * registers aliases. Runtime: both names → one CustomElement class.
 */
export const longFormAliasSmoke = (
  <unkube-cluster name="alias-smoke" cpus="1" memory="1024">
    <unkube-storageclass name="local-path" provisioner="rancher.io/local-path" default />
    <unkube-namespace name="checkout">
      <unkube-serviceaccount name="checkout-api" />
      <unkube-configmap name="api-config" type="env">
        {`LOG_LEVEL: debug`}
      </unkube-configmap>
      <unkube-deployment
        name="api"
        replicas="1"
        image="ghcr.io/acme/checkout-api:pr-482"
        port="8080"
      >
        <unkube-configmap-mount name="api-config" path="/etc/config" />
      </unkube-deployment>
      <unkube-statefulset
        name="redis"
        replicas="1"
        image="redis:7-alpine"
        service-name="redis"
      >
        <unkube-persistentvolumeclaim name="data" size="1Gi" mount="/data" />
      </unkube-statefulset>
      <unkube-daemonset name="log-agent" image="ghcr.io/acme/log-agent:1.4.2" />
      <unkube-cronjob
        name="reconcile-orders"
        schedule="*/5 * * * *"
        image="ghcr.io/acme/checkout-api:pr-482"
      />
      <unkube-service name="api" select="api" port="8080" />
      <unkube-ingress name="checkout" class="traefik">
        <unkube-host name="checkout.localhost">
          <unkube-path path="/" service="api" port="8080" />
        </unkube-host>
      </unkube-ingress>
      <unkube-networkpolicy name="api-ingress" pod="api">
        <unkube-allow from-pod="web" ports="8080" />
      </unkube-networkpolicy>
      <unkube-horizontalpodautoscaler
        name="api"
        target="deploy/api"
        min="1"
        max="3"
        cpu="70"
      />
      <unkube-poddisruptionbudget name="api" select="api" min-available="1" />
      <unkube-resourcequota name="checkout" requests-cpu="2" pods="20" />
    </unkube-namespace>
  </unkube-cluster>
);

void longFormAliasSmoke;
void UnkubeTagAliases;
