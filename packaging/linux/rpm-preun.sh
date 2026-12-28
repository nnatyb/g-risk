if [ "$1" = 0 ]; then svc_stop; if svc_present; then systemctl disable cypher-risk >/dev/null 2>&1 || :; fi; fi
exit 0
