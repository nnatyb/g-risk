drop() { rm -rf "$INCOMING"; exit 1; }
if ! before_files; then drop; fi
mkdir -p "$PROGRAM"
for _f in "$PROGRAM"/*; do [ -e "$_f" ] && rm -rf "$_f"; done
for _f in "$INCOMING"/*; do mv "$_f" "$PROGRAM/" || { recover; drop; }; done
rm -rf "$INCOMING"
cp "$PROGRAM/com.cypher-risk.server.plist" "$PLIST"
chown root:wheel "$PLIST"; chmod 644 "$PLIST"
touch "$LOG_DIR/service.log"
after_files || exit 1
if [ -z "${COMMAND_LINE_INSTALL:-}" ] && [ -n "$(person)" ]; then as_person open "$APP" || :; fi
exit 0
