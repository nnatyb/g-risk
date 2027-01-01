case "$1" in
  abort-upgrade) # the new version refused to install, or could not be unpacked: this one goes on
    if [ -e "$BACKUPS/current" ]; then _r=$(cat "$BACKUPS/current/was-running"); rm -f "$BACKUPS/current"; [ "$_r" != yes ] || svc_start || :; fi ;;
  remove)
    if svc_present; then systemctl daemon-reload; fi
    say "Removed. Your data is kept in $DATA_DIR and $HOME_DIR. To erase it too: sudo apt purge cypher-risk" "Désinstallé. Vos données sont conservées dans $DATA_DIR et $HOME_DIR. Pour les effacer aussi : sudo apt purge cypher-risk" ;;
  purge) delete_everything ;;
esac
exit 0
