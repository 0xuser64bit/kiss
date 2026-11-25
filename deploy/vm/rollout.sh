# Rollout status helpers. Sourcing this file performs no I/O; the caller supplies `remote`.

start_services() {
  local output status
  # Do not put a pipeline in the remote shell: its default options may hide Compose's failure.
  if output=$(remote 'cd ~/kiss && sudo docker compose -f deploy/vm/compose.yml up -d --build 2>&1'); then
    printf '%s\n' "$output" | tail -5
  else
    status=$?
    printf '%s\n' "$output" | tail -5 >&2
    return "$status"
  fi
}

wait_for_health() {
  local host="$1" svc attempt code ready
  for svc in maker-a maker-b keeper; do
    ready=0
    for attempt in $(seq 1 30); do
      if code=$(curl --connect-timeout 5 --max-time 10 -s -o /dev/null -w '%{http_code}' "https://$host/$svc/health"); then
        if [ "$code" = 200 ]; then
          ready=1
          break
        fi
      fi
      if [ "$attempt" -lt 30 ]; then sleep 2; fi
    done
    echo "  https://$host/$svc/health → $code"
    if [ "$ready" != 1 ]; then
      echo "  rollout failed: $svc did not become healthy" >&2
      return 1
    fi
  done
}
