#!/bin/bash
set -euo pipefail
echo "--- screen_time_rules columns ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select column_name from information_schema.columns where table_name='screen_time_rules' and column_name in ('warning_minutes','no_auto_calls') order by column_name;"
echo "--- migrations ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select count(*) from drizzle.__drizzle_migrations;"
echo "--- cpu/disk as buddybase ---"
sudo -u buddybase head -1 /proc/stat
sudo -u buddybase df -Pk / | tail -1
