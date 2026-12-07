#!/bin/bash
set -euo pipefail
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select table_name from information_schema.tables where table_name = 'family_settings';"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select column_name from information_schema.columns where table_name = 'accounts' and column_name in ('totp_secret','totp_enabled','totp_recovery_codes') order by column_name;"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select column_name from information_schema.columns where table_name = 'rooms' and column_name in ('paused','waiting_room_min') order by column_name;"
