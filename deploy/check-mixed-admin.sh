#!/bin/bash
set -euo pipefail
echo "--- room_type enum ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select enum_range(null::room_type);"
echo "--- migrations ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select count(*) from drizzle.__drizzle_migrations;"
echo "--- last admin audit ---"
docker exec buddybase-postgres-1 psql -U kidsplace -d kidsplace -Atc "select action, coalesce(ip,'-') from admin_audit_log order by created_at desc limit 3;"
