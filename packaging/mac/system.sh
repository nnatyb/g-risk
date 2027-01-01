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
SETTINGS_APP="/Applications/CYPHER-Risk Settings.app"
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
# Someone is following the installation in the Installer. Not in Terminal, and not when the organization's management tool
# installs: then no window may open.
on_a_screen() { [ -z "${COMMAND_LINE_INSTALL:-}" ] && [ -n "${INSTALLER_TEMP:-}" ] && [ -n "$(person)" ] && pgrep -x Installer >/dev/null 2>&1; }
# The Installer only says that "an error occurred": the reason is shown in a window of its own.
on_screen() {
  on_a_screen || return 0
  as_person osascript -e 'on run a' -e 'display dialog (item 1 of a) with title "CYPHER-Risk" buttons {"OK"} default button 1 with icon caution giving up after 600' -e 'end run' "$1" >/dev/null 2>&1 || :
}
open_url() { open "$1"; }
show_message() {
  if [ -t 2 ]; then printf '\n  %s\n\n' "$1" >&2; return; fi
  if [ -n "$FR" ]; then _start=Redémarrer; _close=Fermer; else _start=Restart; _close=Close; fi
  _r=$(osascript -e 'on run a' -e 'display dialog (item 1 of a) with title "CYPHER-Risk" buttons {item 2 of a, item 3 of a} default button 2 with icon caution' -e 'end run' "$1" "$_close" "$_start" 2>/dev/null) || return 0
  case $_r in *"$_start"*) osascript -e 'do shell script "/usr/local/bin/cypher-risk restart" with administrator privileges' >/dev/null 2>&1 && open "$(cat "$HOME_DIR/address")" ;; esac
}
# Outside Terminal nothing says which language to use: macOS knows it.
if [ -z "${CYPHER_RISK_LANG:-}${LC_ALL:-}${LC_MESSAGES:-}${LANG:-}" ]; then
  if [ "$(id -u)" -eq 0 ] && [ -n "$(person)" ]; then _l=$(as_person defaults read -g AppleLanguages 2>/dev/null) || _l=; else _l=$(defaults read -g AppleLanguages 2>/dev/null) || _l=; fi
  CYPHER_RISK_LANG=$(printf '%s\n' "$_l" | sed -n '2s/[^A-Za-z-]//gp')
fi

# ---------- the application "CYPHER-Risk Settings" ----------
tell_person() { osascript -e 'on run a' -e 'activate' -e 'display dialog (item 1 of a) with title "CYPHER-Risk" buttons {"OK"} default button 1' -e 'end run' "$1" >/dev/null 2>&1 || :; }
# macOS asks for the password of an administrator. Nothing but these fixed words is run.
as_administrator() { osascript -e "do shell script \"/usr/local/bin/cypher-risk $1\" with administrator privileges" 2>&1; }
settings_window() {
  if [ -n "$FR" ]; then _ask='Que voulez-vous faire ?'; _go=Continuer; _no=Annuler; _1='Redémarrer CYPHER-Risk'; _2='Changer l’usage, le port ou le certificat'; _3='Créer un fichier d’assistance'; _4='Désinstaller CYPHER-Risk'
  else _ask='What do you want to do?'; _go=Continue; _no=Cancel; _1='Restart CYPHER-Risk'; _2='Change who uses it, the port or the certificate'; _3='Make a support file'; _4='Remove CYPHER-Risk'; fi
  _r=$(osascript -e 'on run a' -e 'activate' -e 'set r to choose from list (items 4 thru -1 of a) with title "CYPHER-Risk" with prompt (item 1 of a) OK button name (item 2 of a) cancel button name (item 3 of a) default items {item 4 of a}' -e 'if r is false then return ""' -e 'return item 1 of r' -e 'end run' "$_ask" "$_go" "$_no" "$_1" "$_2" "$_3" "$_4") || return 1
  case $_r in
    "") ;;
    "$_1") if _m=$(as_administrator restart); then open "$APP"; else tell_person "$_m"; fi ;;
    "$_2") open -a Terminal "$PROGRAM/settings.command" ;;
    "$_3") _f=$HOME/CYPHER-Risk-support-$(date +%Y-%m-%d).txt
      if _m=$(manage support --out "$_f" 2>&1); then open -R "$_f"; else tell_person "$_m"; fi ;;
    "$_4")
      if [ -n "$FR" ]; then _q='Désinstaller CYPHER-Risk ? Vos registres, comptes, paramètres et sauvegardes restent sur ce Mac.'; _y=Désinstaller; else _q='Remove CYPHER-Risk? Your registers, accounts, settings and backups stay on this Mac.'; _y=Remove; fi
      osascript -e 'on run a' -e 'display dialog (item 1 of a) with title "CYPHER-Risk" buttons {item 2 of a, item 3 of a} default button 1 cancel button 1 with icon caution' -e 'end run' "$_q" "$_no" "$_y" >/dev/null 2>&1 || return 0
      _m=$(as_administrator uninstall) || :
      tell_person "$_m" ;;
  esac
}
run_as_account() { exec sudo -u "$ACCOUNT" CYPHER_RISK_HOME="$HOME_DIR" "$NODE" "--env-file-if-exists=$HOME_DIR/cypher-risk.env" "$PROGRAM/app/server.js"; }
uninstall() {
  svc_stop
  rm -rf "$PLIST" "$PROGRAM" "$INCOMING" "$APP" "$SETTINGS_APP" /usr/local/bin/cypher-risk
  pkgutil --forget com.cypher-risk.pkg >/dev/null 2>&1 || :
  say "Removed. Your data is kept in $TOP. To erase it too, delete that folder." "Désinstallé. Vos données sont conservées dans $TOP. Pour les effacer aussi, supprimez ce dossier."
}
