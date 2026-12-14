#!/usr/bin/env bash
# Smoke curls against local wrangler (default http://127.0.0.1:8787).
set -euo pipefail

BASE="${1:-http://127.0.0.1:8787}"
ORIGIN="https://demo.github.io"

echo "== ping $BASE/v2/"
curl -fsS "$BASE/v2/" | head -c 400
echo
echo

echo "== OPTIONS CORS"
curl -fsSI -X OPTIONS \
  -H "Origin: $ORIGIN" \
  -H "Access-Control-Request-Method: GET" \
  "$BASE/v2/docker.io/library/nginx/manifests/latest" | tr -d '\r' | grep -iE 'HTTP/|access-control|vary' || true
echo

echo "== GET manifest (docker.io/library/nginx:latest) with CORS Origin"
CODE=$(curl -sS -o /tmp/unkube-reg-manifest.json -w '%{http_code}' \
  -H "Origin: $ORIGIN" \
  -H "Accept: application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json" \
  "$BASE/v2/docker.io/library/nginx/manifests/latest")
echo "status=$CODE"
head -c 300 /tmp/unkube-reg-manifest.json || true
echo
echo

if [[ "$CODE" != "200" ]]; then
  echo "manifest pull failed (status $CODE). Is wrangler running? npm run dev" >&2
  exit 1
fi

# If the body is a manifest list / image manifest with a config digest, try one blob verify path.
DIGEST=$(python3 - <<'PY' 2>/dev/null || true
import json
try:
    m=json.load(open("/tmp/unkube-reg-manifest.json"))
except Exception:
    raise SystemExit
# Prefer first manifest digest from a list; else config digest from an image manifest.
if m.get("manifests"):
    print(m["manifests"][0]["digest"])
elif m.get("config", {}).get("digest"):
    print(m["config"]["digest"])
PY
)

if [[ -n "${DIGEST:-}" ]]; then
  echo "== GET blob $DIGEST (digest verification path)"
  BCODE=$(curl -sS -o /tmp/unkube-reg-blob.bin -w '%{http_code}' \
    -H "Origin: $ORIGIN" \
    "$BASE/v2/docker.io/library/nginx/blobs/$DIGEST")
  echo "blob status=$BCODE size=$(wc -c </tmp/unkube-reg-blob.bin | tr -d ' ')"
  if [[ "$BCODE" != "200" ]]; then
    echo "blob pull failed" >&2
    exit 1
  fi
fi

echo "== reject non-allowlisted registry"
RCODE=$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/v2/evil.example/foo/manifests/latest")
echo "status=$RCODE (expect 403)"
[[ "$RCODE" == "403" ]]

echo "smoke ok"
