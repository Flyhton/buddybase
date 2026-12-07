Betriebs-Checks
===============

Einmalige Prüfskripte für den VPS (Datenbank, Migrationen, Traffic-Quellen,
Hardening). Sie werden per scp nach /tmp kopiert und dort ausgeführt, z. B.:

  scp deploy/checks/check-admin-db.sh buddybase-vps:/tmp/
  ssh buddybase-vps "bash /tmp/check-admin-db.sh; rm -f /tmp/check-admin-db.sh"

Sie sind keine Installations- oder Deploy-Skripte und laufen nicht automatisch.
Aktive Deploy-/Betriebsskripte liegen direkt in deploy/.
