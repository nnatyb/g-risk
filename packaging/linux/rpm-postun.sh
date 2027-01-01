if [ "$1" = 0 ]; then
  if svc_present; then systemctl daemon-reload; fi
  say "Removed. Your data is kept in $DATA_DIR and $HOME_DIR. Delete these folders and $BACKUPS if you no longer need them." "Désinstallé. Vos données sont conservées dans $DATA_DIR et $HOME_DIR. Supprimez ces dossiers et $BACKUPS si vous n’en avez plus besoin."
fi
exit 0
