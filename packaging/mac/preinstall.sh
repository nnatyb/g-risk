# Only checks: until every file is copied, the version that is there goes on running.
rm -rf "$INCOMING"
check_first || exit 1
exit 0
