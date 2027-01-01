# Steps shared by the Linux packages and the Mac package. The build puts this file, after the settings of the system,
# at the top of each install script, so that a script never depends on files it is replacing.
# The system part defines: PROGRAM NODE HOME_DIR DATA_DIR LOG_DIR BACKUPS ACCOUNT NEW_VERSION, and the functions
# svc_present svc_start svc_stop svc_enable svc_disable svc_running make_account find_manual stop_manual back_manual retire_manual.
# Must run in dash, bash 3.2 (Mac) and busybox.

case "${CYPHER_RISK_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-en}}}}" in fr*|FR*) FR=1 ;; *) FR= ;; esac
export CYPHER_RISK_LANG="${FR:+fr}"; [ -n "$FR" ] || CYPHER_RISK_LANG=en
INSTALL_LOG=$LOG_DIR/install.log

log() { { mkdir -p "$LOG_DIR" && printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$INSTALL_LOG"; } 2>/dev/null || :; }
say() { if [ -n "$FR" ]; then _m=$2; else _m=$1; fi; printf 'CYPHER-Risk: %s\n' "$_m"; log "$1"; }
# problem CODE WHAT-en WHAT-fr DATA-en DATA-fr FIX-en FIX-fr
problem() {
  log "$1: $2 / $4"
  if [ -n "$FR" ]; then printf '\n  CYPHER-Risk : %s\n  %s\n  %s\n  (%s, journal : %s)\n\n' "$3" "$5" "$7" "$1" "$INSTALL_LOG" >&2
  else printf '\n  CYPHER-Risk: %s\n  %s\n  %s\n  (%s, log: %s)\n\n' "$2" "$4" "$6" "$1" "$INSTALL_LOG" >&2; fi
  if [ -n "$FR" ]; then on_screen "$3

$5

$7

($1)"; else on_screen "$2

$4

$6

($1)"; fi
}
SAFE_EN='Your data is safe: nothing was changed.'; SAFE_FR='Vos données sont intactes : rien n’a été modifié.'

manage() { CYPHER_RISK_HOME="$HOME_DIR" "$NODE" "$PROGRAM/app/scripts/manage.mjs" "$@"; }
installed_version() { [ -f "$PROGRAM/VERSION" ] && cat "$PROGRAM/VERSION" || :; }
# newer A B: A is a later version than B
newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)" = "$1" ]
}
free_mb() { _d=$1; while [ ! -d "$_d" ]; do _d=$(dirname "$_d"); done; df -Pk "$_d" | awk 'NR==2 { print int($4 / 1024) }'; }
used_mb() { if [ -d "$1" ]; then du -sk "$1" | awk '{ print int($1 / 1024) + 1 }'; else echo 0; fi; }

set_rights() {
  mkdir -p "$HOME_DIR" "$DATA_DIR" "$LOG_DIR"
  chown -R "$ACCOUNT:$ACCOUNT_GROUP" "$DATA_DIR"
  chmod 750 "$DATA_DIR"
  [ "$LOG_DIR" = "$DATA_DIR" ] || { chown "$ACCOUNT:$ACCOUNT_GROUP" "$LOG_DIR"; chmod 750 "$LOG_DIR"; }
  if [ -f "$INSTALL_LOG" ]; then chown "root:$ACCOUNT_GROUP" "$INSTALL_LOG"; chmod 640 "$INSTALL_LOG"; fi
  if [ -f "$LOG_DIR/service.log" ]; then chown "$ACCOUNT:$ACCOUNT_GROUP" "$LOG_DIR/service.log"; chmod 640 "$LOG_DIR/service.log"; fi
  chown "root:$ROOT_GROUP" "$HOME_DIR"; chmod 755 "$HOME_DIR"
  for _f in "$HOME_DIR"/*.env; do [ -f "$_f" ] && chown "root:$ACCOUNT_GROUP" "$_f" && chmod 640 "$_f"; done
  if [ -d "$HOME_DIR/certs" ]; then chown -R "root:$ACCOUNT_GROUP" "$HOME_DIR/certs"; chmod 750 "$HOME_DIR/certs"; find "$HOME_DIR/certs" -type f -exec chmod 640 {} +; fi
  # The address, for people who may not read the settings.
  manage status --json 2>/dev/null | sed -n 's/.*"url":"\([^"]*\)".*/\1/p' > "$HOME_DIR/address" || :
  chmod 644 "$HOME_DIR/address"
}

# Waits until CYPHER-Risk answers. Gives up early when the service has stopped for good.
wait_up() {
  _end=$(( $(date +%s) + ${CYPHER_RISK_INSTALL_WAIT:-60} ))
  while [ "$(date +%s)" -lt "$_end" ]; do
    manage wait --seconds 2 >> "$INSTALL_LOG" 2>&1 && return 0
    if svc_failed; then break; fi
  done
  svc_why >> "$INSTALL_LOG" 2>&1 || :
  return 1
}

# ---------- before the files are copied ----------
# Stops with a message, leaving everything as it was.
check_first() {
  _old=$(installed_version)
  log "== installing $NEW_VERSION over ${_old:-nothing}"
  if [ -n "$_old" ] && newer "$_old" "$NEW_VERSION"; then
    problem CR-507 "Version $_old is installed, which is newer than $NEW_VERSION." "La version $_old est installée, plus récente que $NEW_VERSION." "$SAFE_EN" "$SAFE_FR" \
      "Keep the newer version. An earlier one could damage data it does not know." "Gardez la version récente. Une version antérieure pourrait endommager des données qu’elle ne connaît pas."
    return 1
  fi
  _need=$(( $(used_mb "$DATA_DIR") + 250 )); [ -z "$_old" ] || _need=$(( _need + 200 ))
  _free=$(free_mb "$BACKUPS")
  if [ "$_free" -lt "$_need" ]; then
    problem CR-504 "There is not enough free space: $_need MB are needed, $_free MB are free." "Il n’y a pas assez de place : il faut $_need Mo, il en reste $_free." "$SAFE_EN" "$SAFE_FR" \
      "Free some space, then install again." "Libérez de la place, puis relancez l’installation."
    return 1
  fi
}

# The same, then stops the version that is there and leaves its backup in $BACKUPS/current.
before_files() {
  check_first || return 1
  [ -n "$_old" ] || return 0
  _was=no; if svc_running; then _was=yes; fi
  svc_stop
  _b=$BACKUPS/$_old-$(date -u +%Y%m%d-%H%M%S)
  mkdir -p "$BACKUPS" && chmod 700 "$BACKUPS"
  if ! _out=$(manage backup --to "$_b" 2>&1) || ! cp -a "$PROGRAM" "$_b/program" 2>/dev/null; then
    log "$_out"; rm -rf "$_b"
    [ "$_was" = no ] || svc_start || :
    problem CR-509 "The backup before the update could not be made. The update did not start." "La sauvegarde avant la mise à jour a échoué. La mise à jour n’a pas commencé." "Version $_old is still installed, and your data was not changed." "La version $_old est toujours installée, et vos données n’ont pas été modifiées." \
      "The reason is in the log. Correct it, then install again." "La raison est dans le journal. Corrigez-la, puis relancez l’installation."
    return 1
  fi
  echo "$_was" > "$_b/was-running"
  rm -f "$BACKUPS/current"; ln -s "$_b" "$BACKUPS/current"
  say "Backup of version $_old made in $_b" "Sauvegarde de la version $_old faite dans $_b"
}

# Puts back the version, data and settings kept by before_files.
roll_back() {
  _b=$(cd "$BACKUPS/current" 2>/dev/null && pwd -P) || return 1
  svc_stop
  _failed=$PROGRAM.failed
  rm -rf "$_failed"; mkdir -p "$_failed" || return 1
  # The folder itself stays, because the package manager owns it.
  for _f in "$PROGRAM"/* ; do [ -e "$_f" ] && mv "$_f" "$_failed/"; done
  cp -a "$_b/program/." "$PROGRAM/" || return 1
  manage restore --from "$_b" >> "$INSTALL_LOG" 2>&1 || return 1
  rm -rf "$_failed"
  set_rights
  if [ "$(cat "$_b/was-running")" = yes ]; then
    svc_start || return 1
    wait_up || return 1
  fi
  rm -f "$BACKUPS/current"
}

keep_backups() { # the five latest
  rm -f "$BACKUPS/current"
  ls -1dt "$BACKUPS"/*/ 2>/dev/null | tail -n +6 | while IFS= read -r _d; do [ -f "$_d/backup.json" ] && rm -rf "$_d"; done
  for _d in "$BACKUPS"/*/; do rm -rf "${_d}program"; done 2>/dev/null || :
}

# ---------- after the files are copied ----------
after_files() {
  if [ "$(installed_version)" != "$NEW_VERSION" ]; then
    problem CR-508 "The files of version $NEW_VERSION are not all there." "Les fichiers de la version $NEW_VERSION ne sont pas tous là." 'Your data is safe.' 'Vos données sont intactes.' "Download the package again, check its SHA-256, and reinstall it." "Téléchargez de nouveau le paquet, vérifiez son SHA-256, puis réinstallez-le."
    return 1
  fi
  _err=$("$NODE" -p 1 2>&1 >/dev/null) || {
    problem CR-502 "This system cannot run CYPHER-Risk: $_err" "Ce système ne peut pas exécuter CYPHER-Risk : $_err" 'Your data is safe.' 'Vos données sont intactes.' "Install the missing library (on most systems: libatomic), or use a supported system: see the installation guide." "Installez la bibliothèque manquante (le plus souvent : libatomic), ou utilisez un système pris en charge : voir le guide d’installation."
    [ ! -e "$BACKUPS/current" ] || recover
    return 1; }
  make_account
  mkdir -p "$HOME_DIR" "$DATA_DIR" "$LOG_DIR"
  MANUAL=
  if ! [ -f "$HOME_DIR/cypher-risk.env" ]; then
    MANUAL=$(find_manual)
    if [ -n "$MANUAL" ]; then
      say "Taking over the installation in $MANUAL" "Reprise de l’installation de $MANUAL"
      stop_manual
      if ! manage import --from "$MANUAL" --data "$DATA_SETTING" --log "$LOG_SETTING" >> "$INSTALL_LOG" 2>&1; then
        forget_new_data; back_manual
        problem CR-513 "The earlier installation in $MANUAL could not be taken over." "L’installation précédente de $MANUAL n’a pas pu être reprise." "It was not changed, and it runs as before." "Elle n’a pas été modifiée, et fonctionne comme avant." "The reason is in the log. Correct it, then install again." "La raison est dans le journal. Corrigez-la, puis relancez l’installation."
        return 1
      fi
    else
      _port=$(manage port --want "${CYPHER_RISK_INSTALL_PORT:-4380}")
      [ -n "$_port" ] || _port=4380
      [ "$_port" = "${CYPHER_RISK_INSTALL_PORT:-4380}" ] || say "Port ${CYPHER_RISK_INSTALL_PORT:-4380} is used by another program: CYPHER-Risk takes $_port" "Le port ${CYPHER_RISK_INSTALL_PORT:-4380} est utilisé par un autre programme : CYPHER-Risk prend le $_port"
      CYPHER_RISK_HOME="$HOME_DIR" "$NODE" "$PROGRAM/app/scripts/setup.mjs" --mode personal --port "$_port" --data "$DATA_SETTING" --log "$LOG_SETTING" --yes >> "$INSTALL_LOG" 2>&1
    fi
  fi
  set_rights
  if ! svc_present; then
    say 'This system does not start services itself. Start CYPHER-Risk with: cypher-risk run' 'Ce système ne démarre pas de services. Démarrez CYPHER-Risk avec : cypher-risk run'
    keep_backups; return 0
  fi
  svc_enable
  if svc_start && wait_up; then
    [ -z "$MANUAL" ] || retire_manual
    keep_backups
    say "Version $NEW_VERSION is running. Open $(cat "$HOME_DIR/address")" "La version $NEW_VERSION fonctionne. Ouvrez $(cat "$HOME_DIR/address")"
    if [ -f "$DATA_DIR/setup-code.txt" ]; then say "The first page asks for this code: $(cat "$DATA_DIR/setup-code.txt")" "La première page demande ce code : $(cat "$DATA_DIR/setup-code.txt")" | sed 's/^//'; fi
    return 0
  fi
  manage status 2>&1 | tee -a "$INSTALL_LOG" >&2 || :
  recover
  return 1
}

forget_new_data() { # only what this first installation has just made
  rm -f "$HOME_DIR/cypher-risk.env" "$HOME_DIR/address"; rm -rf "$HOME_DIR/certs"
  find "$DATA_DIR" -mindepth 1 -delete 2>/dev/null || :
}

recover() {
  if [ -e "$BACKUPS/current" ]; then
    if roll_back; then
      problem CR-512 "Version $NEW_VERSION did not start, so version $(installed_version) was put back." "La version $NEW_VERSION n’a pas démarré : la version $(installed_version) a été remise en place." "Your data and settings are as they were before the update." "Vos données et vos paramètres sont comme avant la mise à jour." "Make a support file (cypher-risk support) and report the problem." "Créez un fichier d’assistance (cypher-risk support) et signalez le problème."
    else
      problem CR-520 "Version $NEW_VERSION did not start, and going back did not work by itself." "La version $NEW_VERSION n’a pas démarré, et le retour automatique n’a pas abouti." "Your data is safe in $BACKUPS." "Vos données sont en sécurité dans $BACKUPS." "Do not delete that folder. Follow \"Going back by hand\" in the installation guide." "Ne supprimez pas ce dossier. Suivez « Revenir en arrière à la main » dans le guide d’installation."
    fi
  elif [ -n "${MANUAL:-}" ]; then
    svc_stop; svc_disable; forget_new_data; back_manual
    problem CR-512 "The new version did not start, so the earlier installation in $MANUAL runs again." "La nouvelle version n’a pas démarré : l’installation précédente de $MANUAL fonctionne de nouveau." "That installation was not changed." "Cette installation n’a pas été modifiée." "Make a support file (cypher-risk support) and report the problem." "Créez un fichier d’assistance (cypher-risk support) et signalez le problème."
  else
    svc_stop
    problem CR-512 "CYPHER-Risk is installed but did not start." "CYPHER-Risk est installé mais n’a pas démarré." "Your data, if there was any, is unchanged in $DATA_DIR." "Vos données, s’il y en avait, sont inchangées dans $DATA_DIR." "Correct the cause above, then run: sudo cypher-risk restart" "Corrigez la cause ci-dessus, puis lancez : sudo cypher-risk restart"
  fi
}

# Everything CYPHER-Risk keeps: only on an explicit request.
delete_everything() {
  rm -rf "$HOME_DIR" "$DATA_DIR" "$LOG_DIR" "$BACKUPS"
}
