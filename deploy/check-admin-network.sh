#!/bin/bash
set -euo pipefail
echo "--- env host/port ---"
grep -E '^(HOST|PORT|TRUST_PROXY)=' /opt/buddybase/.env || true
echo "--- listening 3001 ---"
ss -ltnp | grep ':3001' || true
echo "--- ufw ---"
ufw status 2>/dev/null | head -20 || true
echo "--- iptables 3001 ---"
iptables -S 2>/dev/null | grep 3001 || true
