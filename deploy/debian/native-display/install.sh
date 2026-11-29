#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
wall=$1
route=$2
port=$3
id kegwall-display >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin kegwall-display
install -d -m 755 /usr/local/lib/kegwall
install -m 755 "$here/agent.py" /usr/local/lib/kegwall/native-display-client.py
install -m 755 "$here/backlight.py" /usr/local/lib/kegwall/backlight.py
install -m 644 "$here/"*.service "$here/"*.socket /etc/systemd/system/
# Separate from the external webhook token. Preserve the credential on re-runs.
python3 - "$wall" "$route" "$port" <<'PY'
import grp
import json
import os
import re
import secrets
import sys
import tempfile
from pathlib import Path

target = Path('/etc/kegwall/native-agent.json')
try:
    token = json.loads(target.read_text())['token']
    if not re.fullmatch(r'[a-f0-9]{64}', token):
        raise ValueError('Invalid existing native credential')
except FileNotFoundError:
    token = secrets.token_hex(32)

fd, temporary = tempfile.mkstemp(dir=target.parent)
try:
    with os.fdopen(fd, 'w') as output:
        json.dump({'wall': sys.argv[1], 'route': sys.argv[2], 'port': int(sys.argv[3]), 'token': token}, output)
        os.fchown(output.fileno(), 0, grp.getgrnam('kegwall').gr_gid)
        os.fchmod(output.fileno(), 0o640)
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary, target)
finally:
    Path(temporary).unlink(missing_ok=True)
PY
