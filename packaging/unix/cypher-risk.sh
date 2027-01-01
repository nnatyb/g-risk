#!/bin/sh
# The "cypher-risk" command of an installed copy.
@SYSTEM@
@COMMON@
usage() {
  if [ -n "$FR" ]; then cat <<'T'

  cypher-risk open              ouvrir CYPHER-Risk dans le navigateur
  cypher-risk status            fonctionne-t-il, et à quelle adresse
  cypher-risk support [FICHIER] créer un fichier d'assistance, sans secret ni risque
  sudo cypher-risk setup        changer l'usage (seul ou partagé), le port ou le certificat
  sudo cypher-risk start | stop | restart
  sudo cypher-risk logs         les derniers messages
  sudo cypher-risk reset-password [NOM]
  sudo cypher-risk backup DOSSIER     copie complète (arrête CYPHER-Risk un instant)
  sudo cypher-risk restore DOSSIER    remettre une telle copie en place
  sudo cypher-risk recover            base de données endommagée : revenir à la dernière bonne copie quotidienne
  sudo cypher-risk import DOSSIER     reprendre les données d'un ancien dossier, tant qu'il n'y a pas de compte
  sudo cypher-risk uninstall          désinstaller (les données restent)
  sudo cypher-risk delete-data        effacer toutes les données (demande une confirmation)
T
  else cat <<'T'

  cypher-risk open              open CYPHER-Risk in the browser
  cypher-risk status            is it running, and at which address
  cypher-risk support [FILE]    make a support file, without secrets or risks
  sudo cypher-risk setup        change the use (alone or shared), the port or the certificate
  sudo cypher-risk start | stop | restart
  sudo cypher-risk logs         the latest messages
  sudo cypher-risk reset-password [NAME]
  sudo cypher-risk backup FOLDER      complete copy (stops CYPHER-Risk for a moment)
  sudo cypher-risk restore FOLDER     put such a copy back
  sudo cypher-risk recover            when the database is damaged: back to the latest good daily copy
  sudo cypher-risk import FOLDER      take over the data of an earlier folder, while there is no account yet
  sudo cypher-risk uninstall          remove the program (the data stays)
  sudo cypher-risk delete-data        erase all data (asks for confirmation)
T
  fi
  echo
}
root() { [ "$(id -u)" -eq 0 ] || { problem CR-501 "This command needs administrator rights." "Cette commande demande les droits d’administrateur." "$SAFE_EN" "$SAFE_FR" "Run: sudo cypher-risk $CMD" "Lancez : sudo cypher-risk $CMD"; exit 1; }; }
answers() { manage wait --seconds "${1:-30}" > /dev/null 2>&1; }
restart() { set_rights; svc_stop; svc_start || :; if answers; then say "Running. Open $(cat "$HOME_DIR/address")" "En marche. Ouvrez $(cat "$HOME_DIR/address")"; else manage status; return 1; fi; }

CMD=${1:-help}; [ $# -eq 0 ] || shift
case $CMD in
  open)
    URL=$(cat "$HOME_DIR/address" 2>/dev/null || echo http://localhost:4380)
    # A certificate the setup made is not trusted yet: only whether something answers matters here.
    if ! CYPHER_RISK_OPEN_URL=$URL "$NODE" -e 'const u=new URL(process.env.CYPHER_RISK_OPEN_URL);import("node:"+u.protocol.slice(0,-1)).then(m=>m.get({host:"127.0.0.1",port:u.port||(u.protocol==="https:"?443:80),path:"/api/health",rejectUnauthorized:false,timeout:5000},r=>process.exit(r.statusCode===200?0:1)).on("error",()=>process.exit(1)).on("timeout",()=>process.exit(1)))'; then
      show_message "$( [ -n "$FR" ] && printf 'CYPHER-Risk ne répond pas (CR-512). Vos données ne sont pas en cause. Redémarrez-le avec « sudo cypher-risk restart », ou créez un fichier d’assistance avec « cypher-risk support ».' || printf 'CYPHER-Risk does not answer (CR-512). Your data is not affected. Restart it with "sudo cypher-risk restart", or make a support file with "cypher-risk support".')"
      exit 1
    fi
    open_url "$URL" ;;
  settings) settings_window ;;
  status) manage status ;;
  problem) manage problem ;;
  support) manage support ${1:+--out "$1"} ;;
  setup) root; CYPHER_RISK_HOME="$HOME_DIR" "$NODE" "$PROGRAM/app/scripts/setup.mjs" "$@" && case " $* " in *' --check '*|*' --help '*) ;; *) restart ;; esac ;;
  start) root; if answers 2; then manage status; else restart; fi ;;
  stop) root; svc_stop; say Stopped. Arrêté. ;;
  restart) root; restart ;;
  logs) root; tail -n "${1:-100}" "$LOG_DIR/cypher-risk.log" ;;
  reset-password) root; CYPHER_RISK_HOME="$HOME_DIR" "$NODE" "$PROGRAM/app/scripts/reset-password.mjs" "$@" ;;
  import)
    root; [ -n "${1:-}" ] || { usage; exit 2; }
    svc_stop; RC=0
    manage import --from "$1" --data "$DATA_SETTING" --log "$LOG_SETTING" --replace-empty || RC=1
    restart || RC=1
    exit $RC ;;
  recover)
    root; svc_stop; RC=0
    manage recover || RC=1
    restart || RC=1
    exit $RC ;;
  uninstall) root; uninstall ;;
  backup|restore)
    root; [ -n "${1:-}" ] || { usage; exit 2; }
    WAS=no; ! svc_running || WAS=yes
    svc_stop; RC=0
    if [ "$CMD" = backup ]; then manage backup --to "$1" || RC=1; else manage restore --from "$1" || RC=1; fi
    [ "$WAS" = no ] && set_rights || restart || RC=1
    exit $RC ;;
  delete-data)
    root
    if [ "${1:-}" != --yes ]; then
      if [ -n "$FR" ]; then printf '\n  Ceci efface pour toujours les registres, les comptes, les paramètres et les sauvegardes de CYPHER-Risk.\n  Tapez SUPPRIMER pour continuer : '; WORD=SUPPRIMER
      else printf '\n  This erases for good the registers, accounts, settings and backups of CYPHER-Risk.\n  Type DELETE to go on: '; WORD=DELETE; fi
      read -r ANSWER || ANSWER=
      [ "$ANSWER" = "$WORD" ] || { say 'Nothing was deleted.' 'Rien n’a été supprimé.'; exit 1; }
    fi
    svc_stop; delete_everything; LOG_DIR=/dev/null
    say 'All data was deleted.' 'Toutes les données ont été supprimées.' ;;
  run) root; svc_stop 2>/dev/null; run_as_account ;;
  version|--version) cat "$PROGRAM/VERSION" ;;
  *) usage ;;
esac
