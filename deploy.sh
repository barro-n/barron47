#!/usr/bin/env bash
# deploy.sh — Check, commit/push barron47 from Mac, then pull/build/restart/verify on the Ubuntu server.
#
# Usage:
#   ./deploy.sh "Describe your change"
#
# By default, deploys already-committed HEAD (or commits ONLY already-staged changes).
# Set AUTO_COMMIT=1 ./deploy.sh "msg" to opt into staging all changes with git add -A.
# Set SKIP_CHECKS=1 ./deploy.sh "msg" to skip local typecheck/lint/test (not recommended).

set -euo pipefail

DEPLOY_HOST="${DEPLOY_HOST:-barron@ssh.barron47.com}"
DEPLOY_DIR="${DEPLOY_DIR:-/barron47}"
COMMIT_MSG="${1:-Update site}"

cd "$(dirname "$0")"

# 1. Verify build & tests locally on Mac
if [ "${SKIP_CHECKS:-0}" != "1" ]; then
  echo "1/4 Running local checks (typecheck, lint, test)..."
  npm run typecheck
  npm run lint
  npm test
else
  echo "1/4 Skipping local checks (SKIP_CHECKS=1)."
fi

# 2. Commit (safe by default) & push changes to GitHub
echo "2/4 Checking git status & pushing to GitHub..."
git status --short
if ! git diff --cached --quiet; then
  git commit -m "$COMMIT_MSG"
elif [ "${AUTO_COMMIT:-0}" = "1" ] && [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -m "$COMMIT_MSG"
else
  # Block accidental deployment when tracked/untracked edits exist (ignoring only dirty submodule worktree)
  DIRTY_FILES="$(git status --porcelain --ignore-submodules=dirty)"
  if [ -n "$DIRTY_FILES" ]; then
    echo "Refusing to auto-stage uncommitted changes:"
    echo "$DIRTY_FILES"
    echo "Stage intended files with 'git add ...' or pass AUTO_COMMIT=1 to commit all changes."
    exit 1
  fi
fi
git push

# 3. Pull & rebuild on Ubuntu server (no sudo needed; runs npm ci only if package-lock.json changed)
echo "3/4 Pulling & building on ${DEPLOY_HOST}:${DEPLOY_DIR} ..."
ssh "${DEPLOY_HOST}" bash -s <<EOF
set -euo pipefail
cd '${DEPLOY_DIR}'
OLD_LOCK="\$(sha256sum package-lock.json 2>/dev/null || true)"
git pull --ff-only
NEW_LOCK="\$(sha256sum package-lock.json 2>/dev/null || true)"
if [ "\$OLD_LOCK" != "\$NEW_LOCK" ]; then
  echo "package-lock.json changed -> running npm ci..."
  npm ci
fi
npm run build
EOF

# 4. Restart & verify services and HTTP status codes (ssh -t gives sudo a terminal)
echo "4/4 Restarting & verifying deployment..."
ssh -t "${DEPLOY_HOST}" "sudo systemctl restart barron47 && sudo systemctl status barron47 caddy --no-pager"
echo "--- Checking https://barron47.com (expect 200) ---"
ROOT_CODE="000"
for attempt in 1 2 3 4 5; do
  ROOT_CODE="$(curl -s -H 'Accept: text/html' -o /dev/null -w "%{http_code}" https://barron47.com || echo "000")"
  echo "attempt ${attempt}: ${ROOT_CODE}"
  if [ "$ROOT_CODE" = "200" ]; then
    break
  fi
  sleep 2
done
if [ "$ROOT_CODE" != "200" ]; then
  echo "ERROR: Expected HTTP 200 from https://barron47.com, got ${ROOT_CODE}"
  exit 1
fi
echo "--- Checking https://barron47.com/api/admin/users (expect 401 or 403) ---"
ADMIN_API_CODE="$(curl -s -o /dev/null -w "%{http_code}" https://barron47.com/api/admin/users || echo "000")"
echo "status: ${ADMIN_API_CODE}"
if [ "$ADMIN_API_CODE" != "401" ] && [ "$ADMIN_API_CODE" != "403" ]; then
  echo "WARNING: Unexpected HTTP ${ADMIN_API_CODE} from /api/admin/users"
fi

echo "Done!"
