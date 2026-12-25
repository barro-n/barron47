#!/usr/bin/env bash
# scripts/backup-data.sh — Create a verified snapshot of barron47 runtime data.
#
# Intended for Ubuntu cron or a systemd timer, e.g.:
#   0 4 * * * /barron47/scripts/backup-data.sh >> /var/log/barron47-backup.log 2>&1
#
# Environment variables (all optional):
#   DATA_DIR        Source runtime data dir (default: /srv/barron47/data)
#   BACKUP_DIR      Local snapshot dir      (default: /var/backups/barron47)
#   RETENTION_DAYS  Delete local tarballs older than N days (default: 14)
#   RSYNC_DEST      Optional off-host target (e.g. user@backup-host:/path/barron47/)

set -euo pipefail

DATA_DIR="${DATA_DIR:-/srv/barron47/data}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/barron47}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE="${BACKUP_DIR}/barron47-data-${TIMESTAMP}.tar.gz"

if [ ! -d "$DATA_DIR" ]; then
  echo "ERROR: DATA_DIR does not exist: ${DATA_DIR}" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
umask 077

tar -C "$(dirname "$DATA_DIR")" -czf "$ARCHIVE" "$(basename "$DATA_DIR")"
tar -tzf "$ARCHIVE" >/dev/null

SIZE="$(du -h "$ARCHIVE" | awk '{print $1}')"
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Backup created: ${ARCHIVE} (${SIZE})"

if [ -n "${RSYNC_DEST:-}" ]; then
  rsync -az --timeout=60 "$ARCHIVE" "$RSYNC_DEST"
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Synced to ${RSYNC_DEST}"
fi

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'barron47-data-*.tar.gz' -mtime +"$RETENTION_DAYS" -delete
