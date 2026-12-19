#!/usr/bin/env bash
# One-time VPS setup (Ubuntu 22.04/24.04, run as root). Safe to re-run.
# Installs Node 22 + Caddy (automatic HTTPS), a systemd service, firewall and daily backups.
set -euo pipefail
DOMAIN="${DOMAIN:-200-97-180-57.sslip.io}"
APP=/opt/netconnect
DATA=/var/lib/netconnect

apt-get update
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https ufw

if ! command -v node >/dev/null || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi

id netconnect >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin netconnect
mkdir -p "$APP" "$DATA" /var/backups/netconnect
chown -R netconnect:netconnect "$DATA"
chmod 700 "$DATA"

if [ ! -f /etc/netconnect.env ]; then
  cat > /etc/netconnect.env <<EOF
NODE_ENV=production
PORT=8080
DATA_DIR=$DATA
PUBLIC_URL=https://$DOMAIN
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_KEY=$(openssl rand -hex 32)
# Fast2SMS dashboard > Dev API. Without it, sign-in codes cannot be sent.
FAST2SMS_API_KEY=
# Firebase console > Authentication > Users > ⋮ > Password hash parameters (keeps admin passwords working)
FIREBASE_HASH_SIGNER_KEY=
FIREBASE_HASH_SALT_SEPARATOR=Bw==
FIREBASE_HASH_ROUNDS=8
FIREBASE_HASH_MEM_COST=14
# test copy: never push to members' real phones (remove when this becomes the real backend)
DISABLED_FUNCTIONS=sendPushNotification
EOF
  chmod 600 /etc/netconnect.env
  echo "Created /etc/netconnect.env: fill in FAST2SMS_API_KEY and FIREBASE_HASH_SIGNER_KEY."
fi

cp "$APP/server/deploy/netconnect.service" /etc/systemd/system/netconnect.service
sed "s/__DOMAIN__/$DOMAIN/" "$APP/server/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now netconnect
systemctl restart netconnect
systemctl reload caddy || systemctl restart caddy

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

cat > /etc/cron.daily/netconnect-backup <<'EOF'
#!/bin/sh
tar -czf /var/backups/netconnect/data-$(date +%F).tgz -C /var/lib netconnect
find /var/backups/netconnect -name 'data-*.tgz' -mtime +14 -delete
EOF
chmod +x /etc/cron.daily/netconnect-backup

sleep 2
curl -fsS http://127.0.0.1:8080/health && echo " <- server up. Public URL: https://$DOMAIN"
