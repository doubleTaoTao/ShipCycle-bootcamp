#!/usr/bin/env bash
# Bootstrap the local Gitea for ShipCycle integration. Safe to re-run.
#   1. start gitea and wait for it
#   2. admin user (GITEA_OWNER, default beichen); its login secret goes to .env GITEA_ADMIN_SECRET
#   3. API token -> .env GITEA_TOKEN (regenerated only when missing or rejected)
#   4. repo OWNER/REPO, seeded from the committed shared/sample-repo plus .gitea/workflows/ci.yml
#   5. Actions secret CI_HOOK_TOKEN, same value as .env
#   6. runner registration token -> .env GITEA_RUNNER_TOKEN (act_runner reads it on first start)
# Secret values are written to .env only, never printed.
#
# usage (from versions/v4-delivery/reference):  bash deploy/gitea/bootstrap.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

ENV_FILE=.env
HOST_URL=http://localhost:3000
[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE (cp .env.example .env first)"; exit 1; }

env_get() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }
env_set() {  # replace or append KEY=VALUE
  if grep -qE "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"
  else printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"; fi
}
gitea_cli() { docker compose --profile gitea exec -T -u git gitea gitea "$@"; }

OWNER=$(env_get GITEA_OWNER); OWNER=${OWNER:-beichen}
REPO=$(env_get GITEA_REPO); REPO=${REPO:-sample-repo}

echo "[1/6] start gitea"
docker compose --profile gitea up -d gitea
for _ in $(seq 1 60); do
  curl -fsS "$HOST_URL/api/healthz" >/dev/null 2>&1 && break
  sleep 2
done
curl -fsS "$HOST_URL/api/healthz" >/dev/null || { echo "gitea did not become healthy"; exit 1; }

echo "[2/6] admin user $OWNER"
ADMIN_SECRET=$(env_get GITEA_ADMIN_SECRET)
if [ -z "$ADMIN_SECRET" ]; then
  ADMIN_SECRET=$(openssl rand -hex 16)
  env_set GITEA_ADMIN_SECRET "$ADMIN_SECRET"
fi
if gitea_cli admin user list | awk 'NR>1 {print $2}' | grep -qx "$OWNER"; then
  echo "      exists"
else
  gitea_cli admin user create --admin --username "$OWNER" --password "$ADMIN_SECRET" \
    --email "$OWNER@example.com" --must-change-password=false >/dev/null
  echo "      created"
fi

echo "[3/6] API token"
TOKEN=$(env_get GITEA_TOKEN)
if [ -n "$TOKEN" ] && curl -fsS -H "Authorization: token $TOKEN" "$HOST_URL/api/v1/user" >/dev/null 2>&1; then
  echo "      existing token still valid"
else
  # output is "...successfully created: <token>" (or just the token): keep the last field
  TOKEN=$(gitea_cli admin user generate-access-token -u "$OWNER" -t "shipcycle-$(date +%s)" --scopes all \
          | tail -1 | awk '{print $NF}' | tr -d '\r')
  env_set GITEA_TOKEN "$TOKEN"
  echo "      generated"
fi
api() { curl -fsS -H "Authorization: token $TOKEN" -H "Content-Type: application/json" "$@"; }

echo "[4/6] repo $OWNER/$REPO"
if api "$HOST_URL/api/v1/repos/$OWNER/$REPO" >/dev/null 2>&1; then
  echo "      exists"
else
  api -X POST "$HOST_URL/api/v1/user/repos" \
    -d "{\"name\":\"$REPO\",\"default_branch\":\"main\",\"private\":false}" >/dev/null
  echo "      created"
fi
if api "$HOST_URL/api/v1/repos/$OWNER/$REPO" | grep -q '"empty":true'; then
  tmp=$(mktemp -d)
  # committed content only: no __pycache__ / caches from local runs
  git -C ../../.. archive HEAD:shared/sample-repo | tar -x -C "$tmp"
  mkdir -p "$tmp/.gitea/workflows"
  cp deploy/gitea/ci.yml "$tmp/.gitea/workflows/ci.yml"
  g() { git -C "$tmp" -c user.name=ShipCycle -c user.email=bot@shipcycle.local -c credential.helper= "$@"; }
  g init -q -b main
  g add -A
  g commit -qm "init: sample repo with ShipCycle CI"
  g push -q "http://$OWNER:$TOKEN@localhost:3000/$OWNER/$REPO.git" main
  rm -rf "$tmp"
  echo "      seeded from shared/sample-repo + .gitea/workflows/ci.yml"
else
  echo "      already has commits, not re-seeded"
fi

echo "[5/6] Actions secret CI_HOOK_TOKEN"
HOOK=$(env_get CI_HOOK_TOKEN)
[ -n "$HOOK" ] || { echo "      CI_HOOK_TOKEN is empty in .env"; exit 1; }
api -X PUT "$HOST_URL/api/v1/repos/$OWNER/$REPO/actions/secrets/CI_HOOK_TOKEN" \
  -d "{\"data\":\"$HOOK\"}" >/dev/null
echo "      set"

echo "[6/6] runner registration token"
if [ -n "$(env_get GITEA_RUNNER_TOKEN)" ]; then
  echo "      exists"
else
  env_set GITEA_RUNNER_TOKEN "$(gitea_cli actions generate-runner-token | tail -1 | awk '{print $NF}' | tr -d '\r')"
  echo "      generated"
fi

cat <<EOF

Gitea ready: $HOST_URL/$OWNER/$REPO  (login $OWNER, secret in .env GITEA_ADMIN_SECRET)
Next:
  1. in .env set GIT_PROVIDER=gitea and CI_PROVIDER=gitea
  2. docker compose --profile gitea up -d --build
EOF
