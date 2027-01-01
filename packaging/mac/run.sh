#!/bin/sh
# launchd starts this. It runs CYPHER-Risk, and ends with 0 (which launchd takes as "do not start again") for causes
# that starting again cannot cure. After five starts in five minutes it waits ten minutes before the next one.
TOP="/Library/Application Support/CYPHER-Risk"
STARTS=$TOP/data/.starts
NOW=$(date +%s)
rm -f "$TOP/data/.gave-up"
# launchd adds to this file and never makes it smaller.
LOG=/Library/Logs/CYPHER-Risk/service.log
if [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 1048576 ]; then { : > "$LOG"; } 2>/dev/null || :; fi
{ awk -v t=$(( NOW - 300 )) '$1 > t' "$STARTS" 2>/dev/null; echo "$NOW"; } > "$STARTS.new" && mv "$STARTS.new" "$STARTS"
export CYPHER_RISK_HOME="$TOP/settings"
cd "$TOP/program/app" || exit 0
"$TOP/program/bin/node" "--env-file-if-exists=$CYPHER_RISK_HOME/cypher-risk.env" server.js &
CHILD=$!
trap 'kill -TERM $CHILD 2>/dev/null' TERM INT
wait $CHILD; CODE=$?
while kill -0 $CHILD 2>/dev/null; do wait $CHILD; CODE=$?; done
[ $CODE -ne 0 ] || exit 0
case " @PERMANENT@ " in *" $CODE "*) touch "$TOP/data/.gave-up"; exit 0 ;; esac
if [ "$(wc -l < "$STARTS")" -ge 5 ]; then touch "$TOP/data/.gave-up"; echo "CYPHER-Risk was started five times in five minutes: it is tried again in ten minutes, or at once with: sudo cypher-risk restart"; sleep "${CYPHER_RISK_SLOW_PAUSE:-600}" & CHILD=$!; wait $CHILD || exit 0; fi
exit $CODE
