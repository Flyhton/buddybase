#!/bin/bash
# Website deployen und die zwingend erforderlichen Rechte setzen.
# Ohne den chmod-Schritt liefert Apache 403 auf /assets (Logo/Icons kaputt).
set -euo pipefail
HOST="${1:-buddybase-vps}"

scp -r apps/www/dist/* "$HOST:/var/www/html/"
scp apps/www/dist/.htaccess "$HOST:/var/www/html/.htaccess"
scp deploy/fix-www-permissions.sh "$HOST:/tmp/fix-www-permissions.sh"
ssh "$HOST" "bash /tmp/fix-www-permissions.sh"

echo "Deploy abgeschlossen: https://buddy-base.de"
