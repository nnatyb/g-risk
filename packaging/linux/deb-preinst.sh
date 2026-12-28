case "$1" in install|upgrade) before_files || exit 1 ;; abort-upgrade) ;; esac
exit 0
