#!/bin/bash
set -euo pipefail

/opt/bookfinder/venv/bin/python -u /opt/bookfinder/service.py &
helper=$!
/docker-entrypoint.sh "$@" &
web=$!

cleanup() {
  trap - EXIT
  kill -TERM "$helper" "$web" 2>/dev/null || true
  wait "$helper" "$web" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 0' TERM INT
# Restart the container if either essential process exits. tini reaps browser/driver children.
wait -n "$helper" "$web"
