# Source from bash or zsh so the exports remain available in this shell.
if [ -n "${ZSH_VERSION:-}" ]; then
  case "$ZSH_EVAL_CONTEXT" in *:file) ;; *) echo "Use source scripts/apple-env.sh" >&2; exit 1 ;; esac
elif [ -z "${BASH_VERSION:-}" ] || [ "${BASH_SOURCE[0]}" = "$0" ]; then
  echo "Use source scripts/apple-env.sh in bash or zsh" >&2
  exit 1
fi

readyourcode_apple_prompt() {
  while :; do
    printf '%s: ' "$1" >&2
    if [ "${2:-}" = hidden ]; then
      IFS= read -rs apple_answer || return 1
      printf '\n' >&2
    else
      IFS= read -r apple_answer || return 1
    fi
    case "$apple_answer" in *[![:space:]]*) return 0 ;; esac
    echo "A value is required." >&2
  done
}

readyourcode_apple_env() {
  local apple_answer certificate cert_password identity email app_password team repo="" name saved
  case "$-" in *x*) echo "Disable shell tracing before loading secrets." >&2; return 1 ;; esac
  if [ "$#" -eq 1 ] && [ "$1" = --load ]; then
    readyourcode_apple_prompt 'Unlock with .p12 export password (hidden)' hidden || return 1
    cert_password=$apple_answer
    saved=$(printf '%s' "$cert_password" | node scripts/apple-store.mjs load) || return 1
    {
      IFS= read -r certificate &&
      IFS= read -r identity &&
      IFS= read -r email &&
      IFS= read -r app_password &&
      IFS= read -r team
    } <<< "$saved" || return 1
  else
    if [ "$#" -ne 0 ]; then
      if [ "$#" -ne 2 ] || [ "$1" != --github ]; then
        echo "Usage: source scripts/apple-env.sh [--load | --github OWNER/REPO]" >&2
        return 1
      fi
      repo=$2
      case "$repo" in ?*/?*) ;; *) echo "Specify OWNER/REPO." >&2; return 1 ;; esac
      command -v gh >/dev/null || { echo "Install GitHub CLI and run gh auth login first." >&2; return 1; }
    fi

    while :; do
      readyourcode_apple_prompt 'APPLE_CERTIFICATE — path to exported .p12 (without quotes)' || return 1
      case "$apple_answer" in '~/'*) apple_answer="$HOME/${apple_answer#*/}" ;; esac
      case "$apple_answer" in *.[pP]12) ;; *) echo "Expected a .p12 file." >&2; continue ;; esac
      if [ -f "$apple_answer" ] && [ -s "$apple_answer" ] && [ -r "$apple_answer" ]; then
        certificate=$(base64 < "$apple_answer") || return 1
        certificate=${certificate//$'\n'/}
        break
      fi
      echo "Enter a readable, nonempty certificate file." >&2
    done
    readyourcode_apple_prompt 'APPLE_CERTIFICATE_PASSWORD — .p12 export password (hidden)' hidden || return 1
    cert_password=$apple_answer
    readyourcode_apple_prompt 'APPLE_SIGNING_IDENTITY — full Developer ID Application name including team ID' || return 1
    identity=$apple_answer
    readyourcode_apple_prompt 'APPLE_ID — Apple Account email' || return 1
    email=$apple_answer
    readyourcode_apple_prompt 'APPLE_PASSWORD — app-specific password (hidden)' hidden || return 1
    app_password=$apple_answer
    readyourcode_apple_prompt 'APPLE_TEAM_ID — Apple Developer team ID' || return 1
    team=$apple_answer
    if [ -z "$repo" ]; then
      printf '%s\n%s\n%s\n%s\n%s\n%s' "$cert_password" "$certificate" "$identity" "$email" "$app_password" "$team" |
        node scripts/apple-store.mjs save || return 1
    fi
  fi

  if [ -n "$repo" ]; then
    printf 'Create or replace all six Actions secrets in %s? Type yes to proceed: ' "$repo" >&2
    IFS= read -r apple_answer && [ "$apple_answer" = yes ] || return 1
    for name in APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_SIGNING_IDENTITY APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID; do
      case "$name" in
        APPLE_CERTIFICATE) apple_answer=$certificate ;;
        APPLE_CERTIFICATE_PASSWORD) apple_answer=$cert_password ;;
        APPLE_SIGNING_IDENTITY) apple_answer=$identity ;;
        APPLE_ID) apple_answer=$email ;;
        APPLE_PASSWORD) apple_answer=$app_password ;;
        APPLE_TEAM_ID) apple_answer=$team ;;
      esac
      printf '%s' "$apple_answer" | gh secret set "$name" --repo "$repo" || {
        echo "Failed at $name. Earlier secrets may already be updated." >&2
        return 1
      }
    done
    echo "Saved six Actions secrets in $repo." >&2
  else
    export APPLE_CERTIFICATE="$certificate" APPLE_CERTIFICATE_PASSWORD="$cert_password"
    export APPLE_SIGNING_IDENTITY="$identity" APPLE_ID="$email"
    export APPLE_PASSWORD="$app_password" APPLE_TEAM_ID="$team"
    echo "Exported six Apple variables. Reload with source scripts/apple-env.sh --load" >&2
    echo 'Delete the encrypted file after use: rm -i ~/.tauri/readyourcode-apple.enc' >&2
    echo 'Close this terminal session to clear the exported variables.' >&2
  fi
}

if readyourcode_apple_env "$@"; then
  unset -f readyourcode_apple_env readyourcode_apple_prompt
else
  unset -f readyourcode_apple_env readyourcode_apple_prompt
  return 1
fi
