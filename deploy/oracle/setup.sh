#!/usr/bin/env bash
# One-time setup of WebWatch on a fresh Ubuntu VM (made for Oracle Cloud Always Free, Ampere A1 / arm64).
# Safe to run again: each step skips what's already done.
#
#   cd ~/webwatch/deploy/oracle && ./setup.sh
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

# --- 1. Docker ---------------------------------------------------------------------------------
if ! command -v docker >/dev/null 2>&1; then
  say "Installing Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi
if ! id -nG "$USER" | grep -qw docker; then
  sudo usermod -aG docker "$USER"   # lets you run docker without sudo after your next login
fi
DOCKER="sudo docker"

# --- 2. Firewall inside the VM -----------------------------------------------------------------
# Oracle's Ubuntu images ship iptables rules that reject everything except SSH. Open 80 (certificate
# check + redirect) and 443 (HTTPS). You must ALSO open them in the VCN security list (see README).
say "Opening ports 80 and 443 in the VM firewall"
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT
  fi
done
if command -v netfilter-persistent >/dev/null 2>&1; then
  sudo netfilter-persistent save >/dev/null
else
  echo "  (netfilter-persistent not found; the rules last until reboot. Install it with: sudo apt install iptables-persistent)"
fi

# --- 3. Settings (.env) ------------------------------------------------------------------------
if [ ! -f .env ]; then
  say "Creating settings (.env)"
  ip=$(curl -fsS --max-time 5 https://api.ipify.org || true)
  suggestion=${ip:+${ip//./-}.sslip.io}
  read -r -p "Dashboard address${suggestion:+ [$suggestion]}: " domain
  domain=${domain:-$suggestion}
  [ -n "$domain" ] || { echo "A dashboard address is required."; exit 1; }

  generated=$(openssl rand -base64 18 | tr -d '/+=')
  read -r -s -p "Dashboard password [press Enter to generate one]: " password; echo
  password=${password:-$generated}
  # Written single-quoted so Docker Compose keeps $, #, spaces etc. literally; a single quote can't be stored that way.
  case $password in *"'"*) echo "The password can't contain a single quote ('). Run ./setup.sh again."; exit 1 ;; esac

  tz=$(timedatectl show -p Timezone --value 2>/dev/null || echo UTC)
  read -r -p "Time zone for alerts [$tz]: " tz_in
  tz=${tz_in:-$tz}

  umask 077
  printf "WEBWATCH_DOMAIN=%s\nWEBWATCH_PASSWORD='%s'\nTZ=%s\n" "$domain" "$password" "$tz" > .env
  if [ "$password" = "$generated" ]; then
    echo "  Generated password: $password   (also saved in deploy/oracle/.env)"
  fi
fi

# --- 4. Build and start ------------------------------------------------------------------------
mkdir -p ../../data
say "Building and starting WebWatch (the first build takes a few minutes)"
$DOCKER compose up -d --build

domain=$(grep '^WEBWATCH_DOMAIN=' .env | cut -d= -f2-)
say "Done. Open https://$domain (any username, your password)."
echo "  The HTTPS certificate is fetched on the first visit; if the page doesn't load after a minute, run:"
echo "    sudo docker compose logs caddy"
