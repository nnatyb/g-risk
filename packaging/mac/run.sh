#!/bin/sh
# launchd starts this. It runs CYPHER-Risk, and ends with 0 (which launchd takes as "do not start again") for causes
# that starting again cannot cure, or after five starts in five minutes.
TOP="/Library/Application Support/CYPHER-Risk"
STARTS=$TOP/data/.starts
NOW=$(date +%s)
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
if [ "$(wc -l < "$STARTS")" -ge 5 ]; then touch "$TOP/data/.gave-up"; echo "CYPHER-Risk was started five times in five minutes: it stays stopped until someone starts it again."; exit 0; fi
exit $CODE
