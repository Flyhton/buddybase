#!/bin/bash
set -euo pipefail

VHOST=/etc/apache2/sites-enabled/000-default.conf
CONF=/etc/apache2/conf-available/buddybase-security-headers.conf

install -m 0644 /tmp/buddybase-security-headers.conf "$CONF"

if ! grep -q '^ Alias /admin' "$VHOST"; then
  python3 - <<'PY'
from pathlib import Path
p = Path('/etc/apache2/sites-enabled/000-default.conf')
text = p.read_text()
marker = ' ProxyPass /api http://127.0.0.1:3001/api'
block = ''' Alias /admin /opt/buddybase/apps/admin/dist
 <Directory /opt/buddybase/apps/admin/dist>
     Options FollowSymLinks
     AllowOverride None
     Require all granted
     FallbackResource /admin/index.html
 </Directory>

'''
if marker not in text:
    raise SystemExit('ProxyPass marker not found')
text = text.replace(marker, block + marker, 1)
p.write_text(text)
PY
fi

apache2ctl configtest
systemctl reload apache2
echo apache_admin_alias=ok
