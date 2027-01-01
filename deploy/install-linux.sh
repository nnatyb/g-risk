#!/bin/sh
# Runs CYPHER-Risk in the background on a Linux server with systemd: starts at boot, restarts if it stops.
# 1. Put the CYPHER-Risk folder where it will live, for example /opt/cypher-risk, and run the setup:
#      cd /opt/cypher-risk && node scripts/setup.mjs
# 2. Then, in the same folder:
#      sudo sh deploy/install-linux.sh
# Run it again after changing cypher-risk.env: it restarts CYPHER-Risk with the new settings.
# Remove CYPHER-Risk from the server (your data folder is kept):
#      sudo sh deploy/install-linux.sh --uninstall
set -eu

SERVICE=cypher-risk
ACCOUNT=cypher-risk
UNIT=/etc/systemd/system/$SERVICE.service
# The service had this name before version 0.2. It is replaced when it runs from this folder.
OLD_SERVICE=g-risk
OLD_UNIT=/etc/systemd/system/$OLD_SERVICE.service
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ENV_FILE=$ROOT/cypher-risk.env
[ -f "$ENV_FILE" ] || ENV_FILE=$ROOT/$OLD_SERVICE.env

say() { printf '  %s\n' "$*"; }
die() { printf '\n  %s\n\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run this script with sudo:  sudo sh deploy/install-linux.sh"
command -v systemctl >/dev/null 2>&1 || die "This server has no systemd. Use Docker instead (see docs/DEPLOYMENT.md)."

has_old_service() { grep -qxF "WorkingDirectory=$ROOT" "$OLD_UNIT" 2>/dev/null; }

setting() { # value of a setting in the settings file (without its CYPHER_RISK_ prefix, GRISK_ before 0.2), or $2
  v=$(sed -n -E "s/^[[:space:]]*(CYPHER_RISK|GRISK)_$1[[:space:]]*=[[:space:]]*//p" "$ENV_FILE" 2>/dev/null | tail -n 1 | tr -d '\r"'"'")
  [ -n "$v" ] && printf '%s' "$v" || printf '%s' "${2:-}"
}

close_firewall() {
  port=$1
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q '^Status: active'; then ufw delete allow "$port/tcp" >/dev/null 2>&1 || true; fi
  if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
    firewall-cmd --permanent --remove-port="$port/tcp" >/dev/null 2>&1 || true
    firewall-cmd --reload >/dev/null 2>&1 || true
  fi
}

if [ "${1:-}" = "--uninstall" ]; then
  systemctl disable --now "$SERVICE" 2>/dev/null || true
  rm -f "$UNIT"
  if has_old_service; then
    systemctl disable --now "$OLD_SERVICE" 2>/dev/null || true
    rm -f "$OLD_UNIT"
  fi
  systemctl daemon-reload
  close_firewall "$(setting PORT 4380)"
  printf '\n'
  say "CYPHER-Risk no longer runs in the background, and its firewall rule is removed."
  say "Your data is still in $ROOT/$(setting DATA data | sed 's#^\./##'). Delete the folder yourself if you no longer need it."
  say "(The $ACCOUNT account stays; remove it with:  sudo userdel $ACCOUNT)"
  printf '\n'
  exit 0
fi

# ---------- checks ----------
[ -n "${NODE:-}" ] || { [ ! -x "$ROOT/runtime/node" ] || NODE=$ROOT/runtime/node; }
NODE=${NODE:-$(command -v node || true)}
[ -n "$NODE" ] || die "Node.js 22.13 or newer is required. Install the LTS version for all users (https://nodejs.org/en/download, or your distribution's NodeSource packages), then run this script again. If Node.js is installed but sudo cannot find it, run:  sudo NODE=\$(command -v node) sh deploy/install-linux.sh"
NODE=$(readlink -f "$NODE")
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' ||
  die "Node.js $("$NODE" -v) is too old: install 22.13 or newer (LTS)."
say "Node.js $("$NODE" -v) found at $NODE"

[ -f "$ENV_FILE" ] || die "There is no cypher-risk.env yet. Run the setup first, then this script again:  node scripts/setup.mjs"

PORT=$(setting PORT 4380)
HOST=$(setting HOST 127.0.0.1)
DATA=$(setting DATA ./data)
case "$DATA" in /*) ;; *) DATA="$ROOT/${DATA#./}" ;; esac
SCHEME=http
if [ -n "$(setting TLS_PFX)" ] || { [ -n "$(setting TLS_CERT)" ] && [ -n "$(setting TLS_KEY)" ]; }; then SCHEME=https; fi

systemctl stop "$SERVICE" 2>/dev/null || true
WAS_RUNNING=no
if has_old_service; then
  if systemctl is-active --quiet "$OLD_SERVICE"; then WAS_RUNNING=yes; fi
  systemctl stop "$OLD_SERVICE" 2>/dev/null || true
  say "Stopped the $OLD_SERVICE service: $SERVICE replaces it, with the same data and settings"
fi
if ! (cd "$ROOT" && "$NODE" scripts/setup.mjs --check); then
  if [ "$WAS_RUNNING" = yes ]; then systemctl start "$OLD_SERVICE" || true; fi
  die "Fix the problems above (or run \"node scripts/setup.mjs\" again), then run this script again."
fi
(cd "$ROOT" && "$NODE" scripts/setup.mjs --upgrade)
ENV_FILE=$ROOT/cypher-risk.env

# ---------- account and permissions: read the program, write only the data folder ----------
if ! id "$ACCOUNT" >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir "$ROOT" --shell /usr/sbin/nologin "$ACCOUNT" 2>/dev/null ||
    useradd --system --no-create-home --home-dir "$ROOT" --shell /sbin/nologin "$ACCOUNT"
  say "Created the system account $ACCOUNT"
fi
# Files copied from Windows or a ZIP may be writable by everyone: only their owner may change them.
chmod -R go-w "$ROOT"
mkdir -p "$DATA"
chown -R "$ACCOUNT:$ACCOUNT" "$DATA"
chmod 750 "$DATA"
chmod -R o+rX "$ROOT/server.js" "$ROOT/package.json" "$ROOT/src" "$ROOT/public" "$ROOT/methodologies" "$ROOT/libraries"
chown "root:$ACCOUNT" "$ENV_FILE" && chmod 640 "$ENV_FILE"
for f in "$(setting TLS_CERT)" "$(setting TLS_KEY)" "$(setting TLS_PFX)"; do
  [ -n "$f" ] || continue
  case "$f" in /*) p=$f ;; *) p="$ROOT/${f#./}" ;; esac
  chown "root:$ACCOUNT" "$p" && chmod 640 "$p"
done
if ! su -s /bin/sh "$ACCOUNT" -c "test -r '$ROOT/server.js' && test -r '$ENV_FILE' && test -x '$NODE'"; then
  die "The $ACCOUNT account cannot reach $ROOT or $NODE (a home folder is usually private). Move CYPHER-Risk to /opt/cypher-risk and install Node.js for all users, then run this script again."
fi
say "$ACCOUNT may read $ROOT and write $DATA"

# ---------- systemd unit, from deploy/cypher-risk.service ----------
PROTECT_HOME=true
case "$ROOT$NODE" in */home/*|/root/*) PROTECT_HOME=read-only ;; esac
sed -e "s#/opt/cypher-risk/data#$DATA#g" \
    -e "s#/opt/cypher-risk#$ROOT#g" \
    -e "s#/usr/bin/env node#$NODE#" \
    -e "s#^ProtectHome=.*#ProtectHome=$PROTECT_HOME#" \
    "$ROOT/deploy/cypher-risk.service" > "$UNIT"
if [ "$PORT" -lt 1024 ]; then
  sed -i 's/^# *AmbientCapabilities=CAP_NET_BIND_SERVICE/AmbientCapabilities=CAP_NET_BIND_SERVICE/' "$UNIT"
  say "Allowed CYPHER-Risk to use port $PORT (below 1024)"
fi
if has_old_service; then systemctl disable "$OLD_SERVICE" >/dev/null 2>&1 || true; fi
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1
systemctl restart "$SERVICE"
say "Installed the $SERVICE service (starts at boot, restarts if it stops)"

# ---------- firewall ----------
case "$HOST" in
  127.0.0.1|localhost|::1) ;;
  *)
    if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q '^Status: active'; then
      ufw allow "$PORT/tcp" >/dev/null && say "Opened TCP port $PORT in ufw"
    elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
      firewall-cmd --permanent --add-port="$PORT/tcp" >/dev/null && firewall-cmd --reload >/dev/null && say "Opened TCP port $PORT in firewalld"
    fi ;;
esac

# ---------- did it start? ----------
i=0
until "$NODE" -e "require('$SCHEME').get('$SCHEME://127.0.0.1:$PORT/api/health',{rejectUnauthorized:false},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    printf '\n'
    say "CYPHER-Risk did not answer within 30 seconds. Its last messages:"
    journalctl -u "$SERVICE" -n 15 --no-pager | sed 's/^/    /'
    exit 1
  fi
  sleep 1
done
if has_old_service; then
  rm -f "$OLD_UNIT"
  systemctl daemon-reload
  say "Removed the $OLD_SERVICE service. Its account is no longer used; remove it with:  sudo userdel $OLD_SERVICE"
fi

printf '\n'
say "CYPHER-Risk is running. Open $(setting PUBLIC_URL "$SCHEME://$(hostname):$PORT")"
if [ -f "$DATA/setup-code.txt" ]; then
  say "First sign-in: the page asks for this one-time setup code: $(head -n 1 "$DATA/setup-code.txt")"
fi
say "Messages:  journalctl -u $SERVICE -f     Restart:  sudo systemctl restart $SERVICE"
printf '\n'
