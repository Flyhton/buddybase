#!/bin/bash
set -euo pipefail
date
systemctl is-active vnstat
systemctl show vnstat -p ExecStart -p ActiveEnterTimestamp
journalctl -u vnstat -n 20 --no-pager | tail -20
grep -E '^(UpdateInterval|PollInterval|UseLogging|DatabaseDir)' /etc/vnstat.conf 2>/dev/null || true
