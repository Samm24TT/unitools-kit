#!/usr/bin/env bash
# Outbound isolation probe for anyweek-restore-test.ps1.
#
# Runs inside the disposable restore database container before any backup data
# is loaded. It prints facts as KEY=VALUE lines and decides nothing: the restore
# script stops unless every fact shows that the container can reach nothing
# outside its internal Docker network, and treats a missing or unexpected line,
# a missing tool or a non-zero exit as inconclusive, never as blocked.
#
#   TOOLS       ok, or missing:<name> (then nothing else is tested)
#   CONTROL     TCP connection to this container's own network address on port
#               5432: OPEN shows the probe can open connections at all, so a
#               failure to reach the outside is not a broken test
#   ROUTE4/6    DEFAULT if the kernel has a default route, NONE if it has none,
#               ABSENT (IPv6 only) if the protocol is off, UNKNOWN if unreadable
#   TCP_*       connection to a public address by IP (no DNS needed): OPEN,
#               REFUSED, UNREACHABLE, TIMEOUT or OTHER
#   DNS         lookup of a public host name: RESOLVED, NOT_FOUND, TIMEOUT or OTHER
set -u

for tool in timeout getent; do
  command -v "$tool" >/dev/null 2>&1 || { echo "TOOLS=missing:$tool"; exit 0; }
done
echo "TOOLS=ok"

tcp() {
  local out rc
  out=$(timeout 6 bash -c "exec 3<>/dev/tcp/$1/$2" 2>&1)
  rc=$?
  if [ "$rc" -eq 0 ]; then echo OPEN
  elif [ "$rc" -eq 124 ] || [ "$rc" -eq 143 ]; then echo TIMEOUT
  else
    case "$out" in
      *"Connection refused"*) echo REFUSED ;;
      *"Network is unreachable"* | *"Network unreachable"* | *"No route to host"* | *"Cannot assign requested address"* | *"Address family not supported"*) echo UNREACHABLE ;;
      *) echo OTHER ;;
    esac
  fi
}

self=""
read -r self _ < <(getent hosts "$(cat /etc/hostname 2>/dev/null)" 2>/dev/null) || true
if [ -n "$self" ]; then echo "CONTROL=$(tcp "$self" 5432)"; else echo "CONTROL=OTHER"; fi

route4=UNKNOWN
if [ -r /proc/net/route ]; then
  route4=NONE
  while read -r _ dest _; do
    if [ "$dest" = "00000000" ]; then route4=DEFAULT; fi
  done < /proc/net/route
fi
echo "ROUTE4=$route4"

route6=UNKNOWN
if [ ! -e /proc/net/ipv6_route ]; then
  route6=ABSENT
elif [ -r /proc/net/ipv6_route ]; then
  route6=NONE
  while read -r dest len _ _ _ _ _ _ _ iface; do
    if [ "$dest" = "00000000000000000000000000000000" ] && [ "$len" = "00" ] && [ "$iface" != "lo" ]; then route6=DEFAULT; fi
  done < /proc/net/ipv6_route
fi
echo "ROUTE6=$route6"

echo "TCP_IPV4_A=$(tcp 1.1.1.1 443)"
echo "TCP_IPV4_B=$(tcp 8.8.8.8 53)"
echo "TCP_IPV6=$(tcp 2606:4700:4700::1111 443)"

timeout 8 getent ahosts supabase.com >/dev/null 2>&1
rc=$?
case "$rc" in
  0) echo "DNS=RESOLVED" ;;
  2) echo "DNS=NOT_FOUND" ;;
  124) echo "DNS=TIMEOUT" ;;
  *) echo "DNS=OTHER" ;;
esac
