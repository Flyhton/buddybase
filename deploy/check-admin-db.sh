#!/bin/bash
set -euo pipefail
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select table_name from information_schema.tables where table_name in ('admin_accounts','admin_audit_log') order by table_name;"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select count(*) from drizzle.__drizzle_migrations;"
