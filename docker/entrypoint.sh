#!/usr/bin/env bash
# Pondering Orb in one container: the Docker gate (root, holds the socket,
# reads only) and Orb itself as the node user, which can't open the socket.
# If either stops, the other is stopped and the container exits, so Docker's
# restart policy brings both back.
set -u
if [[ "$(id -u)" != 0 ]]; then exec node /app/server/dist/index.js "$@"; fi
pids=()
if [[ -S "${ORB_GATE_SOCKET:-/var/run/docker.sock}" ]]; then
  node /app/server/dist/dockergate.js &
  pids+=($!)
  export DOCKER_HOST="${DOCKER_HOST:-tcp://127.0.0.1:2375}"
fi
setpriv --reuid=node --regid=node --init-groups node /app/server/dist/index.js "$@" &
pids+=($!)
trap 'kill -TERM "${pids[@]}" 2>/dev/null' TERM INT
wait -n "${pids[@]}"
code=$?
kill -TERM "${pids[@]}" 2>/dev/null
wait
exit "$code"
