#!/bin/bash
# Certbot-Deploy-Hook für turn.buddy-base.de
# Kopiert das Let's-Encrypt-Zertifikat an einen für coturn lesbaren Ort
# und startet coturn neu. Installation:
#   install -m 0755 deploy/coturn/certbot-deploy-hook.sh /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
set -euo pipefail

DOMAIN="${RENEWED_LINEAGE:-/etc/letsencrypt/live/turn.buddy-base.de}"
TARGET="/etc/coturn/certs"

install -d -m 0750 -o root -g turnserver "$TARGET"
install -m 0640 -o root -g turnserver "$DOMAIN/fullchain.pem" "$TARGET/fullchain.pem"
install -m 0640 -o root -g turnserver "$DOMAIN/privkey.pem" "$TARGET/privkey.pem"

systemctl restart coturn
echo "[coturn] Zertifikat aus $DOMAIN übernommen und Dienst neu gestartet."
