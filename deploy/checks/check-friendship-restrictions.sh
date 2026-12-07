#!/bin/bash
set -euo pipefail
echo "--- friendship columns ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select column_name from information_schema.columns where table_name='friendships' and column_name in ('paused_at','voice_allowed','calls_allowed') order by column_name;"
echo "--- migrations ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select count(*) from drizzle.__drizzle_migrations;"
