#!/usr/bin/env bash
# deploy.sh — Check, commit/push barron47 from Mac, then pull/build/restart/verify on the Ubuntu server.
#
# Usage:
#   ./deploy.sh "Describe your change"
#
# If there are no uncommitted changes, it skips committing and deploys what's already pushed.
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

# 2. Commit & push changes to GitHub
echo "2/4 Checking git status & pushing to GitHub..."
git status --short
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -m "$COMMIT_MSG"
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
curl -s -o /dev/null -w "%{http_code}\n" https://barron47.com
echo "--- Checking https://barron47.com/admin (expect 403) ---"
curl -s -o /dev/null -w "%{http_code}\n" https://barron47.com/admin

echo "Done!"
