#!/bin/bash
set -euo pipefail

python3 - <<'PY'
from pathlib import Path

path = Path('/etc/letsencrypt/renewal-hooks/deploy/coturn.sh')
data = path.read_bytes().replace(b'\r\n', b'\n')
path.write_bytes(data)
PY

chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
RENEWED_LINEAGE=/etc/letsencrypt/live/turn.buddy-base.de bash /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
systemctl is-active coturn
ls -l /etc/coturn/certs
