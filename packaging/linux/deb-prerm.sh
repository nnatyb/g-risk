case "$1" in remove|deconfigure) svc_stop; if svc_present; then systemctl disable cypher-risk >/dev/null 2>&1 || :; fi ;; esac
exit 0
