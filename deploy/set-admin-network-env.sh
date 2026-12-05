#!/bin/bash
set -euo pipefail
ENV_FILE=/opt/buddybase/.env
if grep -q '^TRUST_PROXY=' "$ENV_FILE"; then
  sed -i 's/^TRUST_PROXY=.*/TRUST_PROXY=true/' "$ENV_FILE"
else
  printf '\nTRUST_PROXY=true\n' >> "$ENV_FILE"
fi
if ! grep -q '^ADMIN_ALLOWED_IPS=' "$ENV_FILE"; then
  printf 'ADMIN_ALLOWED_IPS=\n' >> "$ENV_FILE"
fi
chown root:buddybase "$ENV_FILE"
chmod 640 "$ENV_FILE"
grep -E '^(TRUST_PROXY|ADMIN_ALLOWED_IPS|HOST)=' "$ENV_FILE"
