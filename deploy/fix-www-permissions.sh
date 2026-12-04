#!/bin/bash
# Nach jedem Upload nach /var/www/html ausfuehren.
# scp legt Ordner mit restriktivem umask an (700) -> Apache bekommt 403.
set -euo pipefail
chmod 755 /var/www/html /var/www/html/assets
find /var/www/html/assets -type d -exec chmod 755 {} \;
find /var/www/html/assets -type f -exec chmod 644 {} \;
find /var/www/html -maxdepth 1 -name '*.html' -exec chmod 644 {} \;
echo "Rechte gesetzt: /var/www/html"
