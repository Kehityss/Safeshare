#!/bin/bash
set -euo pipefail

# AWS EC2 / Lightsail User-Data Bootstrap for Safeshare (Docker + Persistent /opt/safeshare/data)
apt-get update -y
apt-get install -y docker.io docker-compose-v2 git curl

systemctl enable --now docker

mkdir -p /opt/safeshare/data
cd /opt/safeshare

if [ ! -d repo ]; then
  git clone https://github.com/Kehityss/Safeshare.git repo
fi
cd repo

PUBLIC_IP=$(curl -s http://169.254.169.254/latest/meta-data/public-ipv4 || echo "localhost")
cat > .env <<EOF
HOST=0.0.0.0
PORT=8080
DATA_DIR=/data
PUBLIC_URL=http://${PUBLIC_IP}:8080
ADMIN_USERNAME=${ADMIN_USERNAME:-admin}
ADMIN_PASSWORD=${ADMIN_PASSWORD:-changeme-safeshare}
ALLOWED_ORIGINS=*
FRAME_ANCESTORS='self' https://*.zoho.com https://*.zohocreator.com https://*.zoho.in
EOF

docker build -t safeshare:latest .
docker rm -f safeshare || true
docker run -d \
  --name safeshare \
  --restart unless-stopped \
  -p 8080:8080 \
  --env-file .env \
  -v /opt/safeshare/data:/data \
  safeshare:latest
