#!/bin/bash
set -euo pipefail

secret=$(openssl rand -hex 32)

install -m 0640 -o root -g turnserver /opt/buddybase/deploy/coturn/turnserver.conf.example /etc/turnserver.conf
sed -i "s|__TURN_SHARED_SECRET__|${secret}|g" /etc/turnserver.conf

install -d -m 0750 -o root -g turnserver /etc/coturn/certs
install -m 0640 -o root -g turnserver /etc/letsencrypt/live/turn.buddy-base.de/fullchain.pem /etc/coturn/certs/fullchain.pem
install -m 0640 -o root -g turnserver /etc/letsencrypt/live/turn.buddy-base.de/privkey.pem /etc/coturn/certs/privkey.pem
install -m 0755 /opt/buddybase/deploy/coturn/certbot-deploy-hook.sh /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
sed -i 's/\r$//' /etc/letsencrypt/renewal-hooks/deploy/coturn.sh

python3 - "$secret" <<'PY'
import pathlib
import sys

secret = sys.argv[1]
path = pathlib.Path('/opt/buddybase/.env')
lines = path.read_text().splitlines()
out = []
seen_host = False
seen_secret = False
for line in lines:
    if line.startswith('TURN_HOST='):
        out.append('TURN_HOST=turn.buddy-base.de')
        seen_host = True
    elif line.startswith('TURN_SHARED_SECRET='):
        out.append(f'TURN_SHARED_SECRET={secret}')
        seen_secret = True
    else:
        out.append(line)
if not seen_host:
    out.append('TURN_HOST=turn.buddy-base.de')
if not seen_secret:
    out.append(f'TURN_SHARED_SECRET={secret}')
path.write_text('\n'.join(out) + '\n')
PY

chown root:buddybase /opt/buddybase/.env
chmod 640 /opt/buddybase/.env

ufw allow 3478/tcp >/dev/null
ufw allow 3478/udp >/dev/null
ufw allow 5349/tcp >/dev/null
ufw allow 5349/udp >/dev/null
ufw allow 49152:65535/udp >/dev/null

systemctl enable --now coturn
systemctl restart buddybase-server
sleep 2

echo "coturn=$(systemctl is-active coturn)"
echo "server=$(systemctl is-active buddybase-server)"
echo "turn_host=$(grep '^TURN_HOST=' /opt/buddybase/.env)"
if grep -q '^TURN_SHARED_SECRET=..*' /opt/buddybase/.env; then
  echo "secret_set=yes"
else
  echo "secret_set=no"
fi
ss -lunpt | grep -E ':3478|:5349' || true
