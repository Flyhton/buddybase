#!/bin/bash
set -euo pipefail
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select column_name from information_schema.columns where table_name='rooms' and column_name in ('archived_at','archived_by') order by column_name;"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select count(*) from drizzle.__drizzle_migrations;"
