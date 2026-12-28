# Mac: where things are, and how launchd runs CYPHER-Risk.
TOP="/Library/Application Support/CYPHER-Risk"
PROGRAM=$TOP/program
INCOMING=$TOP/incoming
NODE=$PROGRAM/bin/node
HOME_DIR=$TOP/settings
DATA_DIR=$TOP/data
LOG_DIR=/Library/Logs/CYPHER-Risk
BACKUPS=$TOP/backups
DATA_SETTING=$DATA_DIR
LOG_SETTING=$LOG_DIR/cypher-risk.log
ACCOUNT=_cypherrisk ACCOUNT_GROUP=_cypherrisk ROOT_GROUP=wheel
NEW_VERSION=@VERSION@
LABEL=com.cypher-risk.server
PLIST=/Library/LaunchDaemons/$LABEL.plist
APP=/Applications/CYPHER-Risk.app
PATH=/usr/bin:/bin:/usr/sbin:/sbin

svc_present() { [ -f "$PLIST" ]; }
svc_loaded() { launchctl print "system/$LABEL" >/dev/null 2>&1; }
svc_start() { rm -f "$DATA_DIR/.starts" "$DATA_DIR/.gave-up"; launchctl enable "system/$LABEL"; if svc_loaded; then launchctl kickstart "system/$LABEL"; else launchctl bootstrap system "$PLIST"; fi; }
svc_stop() {
  svc_loaded || return 0
  launchctl bootout "system/$LABEL" 2>/dev/null || :
  _n=0; while svc_loaded && [ $_n -lt 100 ]; do sleep 0.2; _n=$(( _n + 1 )); done
}
svc_running() { launchctl print "system/$LABEL" 2>/dev/null | grep -q 'state = running'; }
svc_failed() { [ -f "$DATA_DIR/.gave-up" ]; }
svc_why() { launchctl print "system/$LABEL" 2>&1 | head -n 40; tail -n 30 "$LOG_DIR/service.log"; }
svc_enable() { :; }
svc_disable() { svc_stop; }

make_account() {
  if dscl . -read /Users/$ACCOUNT >/dev/null 2>&1; then return; fi
  _id=300
  while dscl . -list /Users UniqueID | awk '{ print $2 }' | grep -qx "$_id" || dscl . -list /Groups PrimaryGroupID | awk '{ print $2 }' | grep -qx "$_id"; do _id=$(( _id + 1 )); done
  dscl . -create /Groups/$ACCOUNT_GROUP
  dscl . -create /Groups/$ACCOUNT_GROUP PrimaryGroupID "$_id"
  dscl . -create /Groups/$ACCOUNT_GROUP RealName CYPHER-Risk
  dscl . -create /Users/$ACCOUNT
  dscl . -create /Users/$ACCOUNT UniqueID "$_id"
  dscl . -create /Users/$ACCOUNT PrimaryGroupID "$_id"
  dscl . -create /Users/$ACCOUNT RealName CYPHER-Risk
  dscl . -create /Users/$ACCOUNT NFSHomeDirectory /var/empty
  dscl . -create /Users/$ACCOUNT UserShell /usr/bin/false
  dscl . -create /Users/$ACCOUNT IsHidden 1
}

# There was no installer for Mac before: an earlier folder is taken over with "cypher-risk import".
find_manual() { :; }
stop_manual() { :; }
back_manual() { :; }
retire_manual() { :; }

person() { stat -f %Su /dev/console 2>/dev/null | grep -vx -e root -e _mbsetupuser -e loginwindow || :; }
as_person() { launchctl asuser "$(id -u "$(person)")" sudo -u "$(person)" "$@"; }
# The Installer only says that "an error occurred": the reason is shown in a window of its own.
on_screen() {
  [ -z "${COMMAND_LINE_INSTALL:-}" ] && [ -n "${INSTALLER_TEMP:-}" ] && [ -n "$(person)" ] || return 0
  as_person osascript -e 'on run a' -e 'display dialog (item 1 of a) with title "CYPHER-Risk" buttons {"OK"} default button 1 with icon caution giving up after 600' -e 'end run' "$1" >/dev/null 2>&1 || :
}
open_url() { open "$1"; }
show_message() {
  if [ -t 2 ]; then printf '\n  %s\n\n' "$1" >&2; return; fi
  if [ -n "$FR" ]; then _start=Redémarrer; _close=Fermer; else _start=Restart; _close=Close; fi
  _r=$(osascript -e 'on run a' -e 'display dialog (item 1 of a) with title "CYPHER-Risk" buttons {item 2 of a, item 3 of a} default button 2 with icon caution' -e 'end run' "$1" "$_close" "$_start" 2>/dev/null) || return 0
  case $_r in *"$_start"*) osascript -e 'do shell script "/usr/local/bin/cypher-risk restart" with administrator privileges' >/dev/null 2>&1 && open "$(cat "$HOME_DIR/address")" ;; esac
}
run_as_account() { exec sudo -u "$ACCOUNT" CYPHER_RISK_HOME="$HOME_DIR" "$NODE" "--env-file-if-exists=$HOME_DIR/cypher-risk.env" "$PROGRAM/app/server.js"; }
uninstall() {
  svc_stop
  rm -rf "$PLIST" "$PROGRAM" "$INCOMING" "$APP" /usr/local/bin/cypher-risk
  pkgutil --forget com.cypher-risk.pkg >/dev/null 2>&1 || :
  say "Removed. Your data is kept in $TOP. To erase it too, delete that folder." "Désinstallé. Vos données sont conservées dans $TOP. Pour les effacer aussi, supprimez ce dossier."
}
