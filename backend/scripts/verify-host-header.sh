#!/usr/bin/env bash
# Host Header Injection check (VAPT). Run from any machine:
#   bash backend/scripts/verify-host-header.sh [domain]
# PASS = forged Host is dropped/rejected and never echoed in Location.
DOMAIN="${1:-structuralexcellenceawardbd.com}"
EVIL="evil.com"
fail=0

check() { # label, curl args...
  local label="$1"; shift
  local out code loc
  out=$(curl -skI -m 10 "$@" 2>/dev/null)
  code=$(printf '%s' "$out" | awk 'NR==1{print $2}')
  loc=$(printf '%s' "$out" | awk 'tolower($1)=="location:"{print $2}' | tr -d '\r')
  if [[ "$loc" == *"$EVIL"* ]]; then
    echo "FAIL  $label -> ${code:-none} Location: $loc"; fail=1
  elif [[ -z "$code" || "$code" == 400 || "$code" == 421 ]]; then
    echo "PASS  $label -> ${code:-connection dropped}"
  else
    echo "WARN  $label -> $code (forged host accepted, not reflected)"
  fi
}

check "HTTP  Host: $EVIL"              -H "Host: $EVIL" "http://$DOMAIN/"
check "HTTPS Host: $EVIL"              -H "Host: $EVIL" "https://$DOMAIN/"
check "HTTP  X-Forwarded-Host: $EVIL"  -H "X-Forwarded-Host: $EVIL" "http://$DOMAIN/"
check "HTTPS X-Forwarded-Host: $EVIL"  -H "X-Forwarded-Host: $EVIL" "https://$DOMAIN/api/auth/me"
check "HTTPS Host: $DOMAIN@$EVIL"      -H "Host: $DOMAIN@$EVIL" "https://$DOMAIN/"
exit $fail
