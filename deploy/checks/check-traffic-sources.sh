#!/bin/bash
set -euo pipefail
echo "--- systemd hardening (live unit) ---"
systemctl show buddybase-server -p User -p ProtectSystem -p PrivateDevices -p ProtectHome -p ReadWritePaths
echo "--- read /proc/net/dev as buddybase ---"
sudo -u buddybase head -n 5 /proc/net/dev 2>&1 || true
echo "--- vnstat ---"
command -v vnstat || echo "vnstat=missing"
if command -v vnstat >/dev/null 2>&1; then
  ls -l /var/lib/vnstat 2>/dev/null || true
  sudo -u buddybase timeout 5 vnstat --json 2>&1 | head -c 200 || true
  echo
fi
echo "--- turn/livekit env presence ---"
grep -q '^TURN_HOST=.' /opt/buddybase/.env && echo "turn_host=set" || echo "turn_host=unset"
grep -q '^LIVEKIT_URL=.' /opt/buddybase/.env && echo "livekit_url=set" || echo "livekit_url=unset"
echo "--- services ---"
systemctl is-active buddybase-server buddybase-web coturn apache2
echo "--- envelope types (counts) ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select envelope_type, count(*) from encrypted_envelopes group by envelope_type order by count(*) desc;" 2>/dev/null || true
