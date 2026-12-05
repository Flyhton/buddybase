#!/bin/bash
set -euo pipefail

CONF=/etc/apache2/sites-enabled/000-default.conf
BACKUP=/root/000-default.conf.bak.$(date +%Y%m%d-%H%M%S)
cp "$CONF" "$BACKUP"

python3 - "$CONF" <<'PY'
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
lines = path.read_text().splitlines(keepends=True)
expected_proto = 'RequestHeader set X-Forwarded-Proto " https\\'
expected_port = 'RequestHeader set X-Forwarded-Port \\443\\'
if lines[31].strip() != expected_proto or lines[32].strip() != expected_port:
    raise SystemExit('unexpected Apache header lines; aborting')
lines[31] = '    RequestHeader set X-Forwarded-Proto "https"\n'
lines[32] = '    RequestHeader set X-Forwarded-Port "443"\n'
path.write_text(''.join(lines))
PY

if ! apache2ctl configtest; then
  cp "$BACKUP" "$CONF"
  apache2ctl configtest || true
  echo "apache_configtest=failed_restored=$BACKUP"
  exit 1
fi

systemctl reload apache2
echo "apache_configtest=ok backup=$BACKUP"
curl -sS -o /dev/null -w "site=%{http_code}\n" https://buddy-base.de/
