#!/usr/bin/env bash
# Kopiert den Client-Changelog auf den Server, damit der Info-Kanal
# ("BuddyBase Info") die aktuellen Release Notes anzeigt. Kein Restart nötig:
# der Server erkennt die Änderung über mtime und liest sie beim nächsten
# /api/info-Request neu ein.
set -euo pipefail
scp apps/client/CHANGELOG.md buddybase-vps:/opt/buddybase/apps/client/CHANGELOG.md
echo "Release Notes synchronisiert."
