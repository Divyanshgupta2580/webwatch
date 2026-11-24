#!/usr/bin/env bash
# Pull the latest WebWatch and restart it. Your data (../../data) and settings (.env) are kept.
#
#   cd ~/webwatch/deploy/oracle && ./update.sh
set -euo pipefail
cd "$(dirname "$0")"

git pull --ff-only
sudo docker compose up -d --build
sudo docker image prune -f >/dev/null   # drop the previous build so the disk doesn't fill up
echo "WebWatch updated."
