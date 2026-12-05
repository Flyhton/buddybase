#!/bin/bash
set -euo pipefail

ENV_FILE=/opt/buddybase/.env
if grep -q '^TOTP_ENCRYPTION_KEY=.\+' "$ENV_FILE"; then
  echo "totp_key=already_set"
  exit 0
fi

key=$(openssl rand -base64 32)
sed -i '/^TOTP_ENCRYPTION_KEY=/d' "$ENV_FILE"
printf '\nTOTP_ENCRYPTION_KEY=%s\n' "$key" >> "$ENV_FILE"
chown root:buddybase "$ENV_FILE"
chmod 640 "$ENV_FILE"
echo "totp_key=set"
