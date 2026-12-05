#!/bin/bash
set -euo pipefail
sudo -u buddybase vnstat --json > /tmp/vnstat.json
python3 - <<'PY'
import json
with open('/tmp/vnstat.json') as f:
    data = json.load(f)
for item in data.get('interfaces', []):
    day = (item.get('traffic') or {}).get('day') or []
    month = (item.get('traffic') or {}).get('month') or []
    print(item.get('name'), 'day', day[0]['rx'] if day else None, day[0]['tx'] if day else None,
          'month', month[0]['rx'] if month else None, month[0]['tx'] if month else None)
PY
rm -f /tmp/vnstat.json
