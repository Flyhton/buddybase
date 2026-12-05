#!/bin/bash
set -euo pipefail
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select table_name from information_schema.tables where table_name = 'password_resets';"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select count(*) from drizzle.__drizzle_migrations;"
