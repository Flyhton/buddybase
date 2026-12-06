#!/bin/bash
set -euo pipefail
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select count(*) from drizzle.__drizzle_migrations;"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select column_name || '|' || column_default || '|' || is_nullable from information_schema.columns where table_name='screen_time_rules' and column_name='unlimited';"
