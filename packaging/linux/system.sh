# Linux: where things are, and how systemd runs CYPHER-Risk.
PROGRAM=/usr/lib/cypher-risk
NODE=$PROGRAM/bin/node
HOME_DIR=/etc/cypher-risk
DATA_DIR=/var/lib/cypher-risk
LOG_DIR=/var/log/cypher-risk
BACKUPS=/var/backups/cypher-risk
DATA_SETTING=$DATA_DIR
LOG_SETTING=$LOG_DIR/cypher-risk.log
ACCOUNT=cypher-risk ACCOUNT_GROUP=cypher-risk ROOT_GROUP=root
NEW_VERSION=@VERSION@
UNITS=/etc/systemd/system

svc_present() { [ -d /run/systemd/system ]; }
svc_start() { systemctl reset-failed cypher-risk 2>/dev/null || :; systemctl start cypher-risk; }
svc_stop() { if svc_present; then systemctl stop cypher-risk 2>/dev/null || :; fi; }
svc_running() { svc_present && systemctl is-active --quiet cypher-risk; }
svc_failed() { systemctl is-failed --quiet cypher-risk; }
svc_why() { systemctl status cypher-risk --no-pager -l -n 20; }
svc_enable() { systemctl daemon-reload; systemctl enable cypher-risk >/dev/null 2>&1 || :; }
svc_disable() { systemctl disable cypher-risk >/dev/null 2>&1 || :; systemctl daemon-reload; }

make_account() {
  getent group cypher-risk >/dev/null || groupadd --system cypher-risk
  getent passwd cypher-risk >/dev/null || useradd --system --gid cypher-risk --no-create-home --home-dir "$DATA_DIR" --shell /usr/sbin/nologin cypher-risk
}

# An installation made with deploy/install-linux.sh, before there were packages. Its unit is in /etc, where it would
# hide the one of the package.
find_manual() {
  for _u in cypher-risk g-risk; do
    [ -f "$UNITS/$_u.service" ] || continue
    _d=$(sed -n 's/^WorkingDirectory=//p' "$UNITS/$_u.service" | head -n 1)
    if [ -n "$_d" ] && [ -f "$_d/server.js" ]; then echo "$_d"; return; fi
  done
}
stop_manual() {
  mkdir -p "$BACKUPS/earlier-units"
  : > "$BACKUPS/earlier-units/running"
  for _u in cypher-risk g-risk; do
    [ -f "$UNITS/$_u.service" ] || continue
    if svc_present && systemctl is-active --quiet "$_u"; then echo "$_u" >> "$BACKUPS/earlier-units/running"; fi
    if svc_present; then systemctl stop "$_u" || :; systemctl disable "$_u" >/dev/null 2>&1 || :; fi
    mv "$UNITS/$_u.service" "$BACKUPS/earlier-units/"
  done
  if svc_present; then systemctl daemon-reload; fi
}
back_manual() {
  for _f in "$BACKUPS"/earlier-units/*.service; do
    [ -f "$_f" ] || continue
    mv "$_f" "$UNITS/"
    if svc_present; then systemctl daemon-reload; systemctl enable "$(basename "$_f" .service)" >/dev/null 2>&1 || :; fi
  done
  while IFS= read -r _u; do systemctl start "$_u" || :; done < "$BACKUPS/earlier-units/running"
  rm -rf "$BACKUPS/earlier-units"
}
retire_manual() { say "The earlier folder $MANUAL was not changed. Delete it once you have checked your data." "L’ancien dossier $MANUAL n’a pas été modifié. Supprimez-le quand vous aurez vérifié vos données."; }

on_screen() { :; } # the package tools show what the scripts print
run_as_account() { exec su -s /bin/sh "$ACCOUNT" -c "CYPHER_RISK_HOME='$HOME_DIR' exec '$NODE' '--env-file-if-exists=$HOME_DIR/cypher-risk.env' '$PROGRAM/app/server.js'"; }
uninstall() { say 'Remove it with the tool of this system: sudo apt remove cypher-risk, or: sudo dnf remove cypher-risk' 'Désinstallez-le avec l’outil du système : sudo apt remove cypher-risk, ou : sudo dnf remove cypher-risk'; return 1; }
settings_window() { usage; }
open_url() { xdg-open "$1" >/dev/null 2>&1 || printf '%s\n' "$1"; }
show_message() {
  printf '\n  %s\n\n' "$1" >&2
  if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then zenity --error --no-markup --text="$1" 2>/dev/null || kdialog --error "$1" 2>/dev/null || notify-send CYPHER-Risk "$1" 2>/dev/null || :; fi
}
