# From the project root in zsh or bash: source scripts/signing-env.sh [--init] [--clipboard]
if [ -n "${ZSH_VERSION:-}" ]; then
  case "$ZSH_EVAL_CONTEXT" in *:file) ;; *) echo "Use source scripts/signing-env.sh" >&2; exit 1 ;; esac
elif [ -z "${BASH_VERSION:-}" ] || [ "${BASH_SOURCE[0]}" = "$0" ]; then
  echo "Use source scripts/signing-env.sh in bash or zsh" >&2
  exit 1
fi

readyourcode_load_signing_env() {
  local key="${RYC_SIGNING_KEY_FILE:-$HOME/.tauri/readyourcode.key}"
  local password confirmation private_key public_key
  case "$-" in *x*) echo "Disable shell tracing before loading secrets." >&2; return 1 ;; esac
  case "$*" in
    --init|'--init --clipboard')
      if [ -e "$key" ] || [ -e "$key.pub" ] || [ -L "$key" ] || [ -L "$key.pub" ]; then
        echo "Refusing to replace existing signing files at $key." >&2
        return 1
      fi
      ;;
    ''|--clipboard)
      if [ ! -s "$key" ] || [ ! -s "$key.pub" ]; then
        echo "Expected $key and $key.pub. Restore existing keys or use --init for a new project." >&2
        return 1
      fi
      ;;
    *) echo "Usage: source scripts/signing-env.sh [--init] [--clipboard]" >&2; return 1 ;;
  esac
  case "$*" in
    --clipboard|'--init --clipboard')
      password=$(pbpaste) || return 1
      password=${password%$'\r'}
      case "$password" in
        *$'\n'*|*$'\r'*) echo "Copy a single-line password." >&2; return 1 ;;
      esac
      ;;
    ''|--init)
      printf 'Type or paste signing password (hidden), then press Enter: ' >&2
      IFS= read -rs password || return 1
      printf '\n' >&2
      if [ "${1:-}" = --init ]; then
        printf 'Confirm password (hidden): ' >&2
        IFS= read -rs confirmation || return 1
        printf '\n' >&2
        if [ "$password" != "$confirmation" ]; then
          echo "Passwords do not match." >&2
          return 1
        fi
      fi
      ;;
  esac
  if [ -z "$password" ]; then
    echo "A password-protected key is required." >&2
    return 1
  fi
  if [ "${1:-}" = --init ]; then
    # Pass the password through stdin so it stays out of the process arguments.
    (umask 077 && mkdir -p "$(dirname "$key")" &&
      printf '%s' "$password" | node -e '
        const password = require("node:fs").readFileSync(0, "utf8");
        require("@tauri-apps/cli").run([
          "signer", "generate", "-w", process.argv[1], "--password=" + password
        ], "tauri").catch(() => {
          console.error("Failed to generate signing keys.");
          process.exitCode = 1;
        });
      ' "$key") || return 1
  fi
  private_key=$(cat "$key") && public_key=$(cat "$key.pub") || return 1
  # Sign a disposable file before changing the caller's environment.
  (
    umask 077
    probe=$(mktemp -d) || exit 1
    trap 'rm -f "$probe/check" "$probe/check.sig"; rmdir "$probe"' EXIT
    printf 'signing test' > "$probe/check" || exit 1
    unset TAURI_SIGNING_PRIVATE_KEY_PATH
    export TAURI_SIGNING_PRIVATE_KEY="$private_key" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$password"
    pnpm exec tauri signer sign "$probe/check" >/dev/null
  ) || return 1
  export TAURI_SIGNING_PRIVATE_KEY="$private_key"
  export TAURI_SIGNING_PUBLIC_KEY="$public_key"
  export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$password"
  echo "Loaded the three Tauri signing variables in this shell."
}

if readyourcode_load_signing_env "$@"; then
  unset -f readyourcode_load_signing_env
else
  unset -f readyourcode_load_signing_env
  return 1
fi
