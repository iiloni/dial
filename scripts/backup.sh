#!/usr/bin/env bash
# Server backups for a production deployment, run on its host. See docs/backups.md.
#
# Works from a checkout (this file in scripts/) and from a deployment directory that holds
# only a Compose file and its .env: copy this file next to the Compose file. Development
# stacks use ./scripts/dev.sh backup instead.
set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
started_in=$PWD

usage() {
    cat <<'USAGE'
Usage: backup.sh <command>

  create                      Back up the database while Dial runs
  list                        List the backups on the server
  inspect <backup>            Check a backup's files against their checksums
  export <backup> [file]      Copy a backup out of the server's volume
  import <file>               Add a backup made elsewhere to the server's list
  restore <backup|file> [-y]  Stop Dial, replace its data with a backup, start it again
  prune --kind K --keep N     Remove all but the newest N backups of one kind

<backup> is a name from 'list'. Set DIAL_COMPOSE_DIR when the Compose file is elsewhere.
USAGE
}

# Compose itself knows which files to use, from COMPOSE_FILE in .env or by their usual names.
is_deployment() {
    local file
    for file in "$1"/{compose,docker-compose}.{yaml,yml} "$1/compose.dial.yaml"; do
        [[ -f "$file" ]] && return 0
    done
    grep -qs '^COMPOSE_FILE=' "$1/.env"
}

compose_dir() {
    local dir
    if [[ -n "${DIAL_COMPOSE_DIR:-}" ]]; then
        (cd "$DIAL_COMPOSE_DIR" && pwd)
        return
    fi
    for dir in "$script_dir" "$script_dir/.."; do
        if is_deployment "$dir"; then
            (cd "$dir" && pwd)
            return
        fi
    done
    echo "No Compose file beside this script or above it. Set DIAL_COMPOSE_DIR." >&2
    return 1
}

# Paths the caller gave are relative to where they ran the script, not to the Compose file.
absolute() {
    if [[ "$1" == /* ]]; then echo "$1"; else echo "$started_in/$1"; fi
}

app_running() {
    [[ -n "$(docker compose ps --status running -q "$app_service" 2>/dev/null)" ]]
}

# In the running server's container when there is one. Otherwise in a container of its own,
# which starts Postgres if it is down: a server that is stopped can still be backed up.
in_app() {
    if app_running; then
        docker compose exec -T "$app_service" "$@"
    else
        docker compose run --rm -T "$app_service" "$@"
    fi
}

cli() {
    in_app node dist/backups/cli.mjs "$@"
}

confirm() {
    local answer
    read -r -p "$1 [y/N] " answer
    [[ "$answer" == "y" || "$answer" == "Y" ]]
}

command=${1:-help}
[[ $# -eq 0 ]] || shift

case "$command" in
    help|-h|--help)
        usage
        exit 0
        ;;
esac

cd "$(compose_dir)"

# A deployment with other apps calls the service `dial` and says so once, in .env.
if [[ -z "${DIAL_APP_SERVICE:-}" && -f .env ]]; then
    DIAL_APP_SERVICE=$(sed -n 's/^DIAL_APP_SERVICE=//p' .env | tail -n 1)
fi
app_service=${DIAL_APP_SERVICE:-app}

case "$command" in
    create|list|inspect|prune)
        cli "$command" "$@"
        ;;
    export)
        name=${1:?Usage: backup.sh export <backup> [file]}
        target=$(absolute "${2:-$name}")
        if [[ -e "$target" ]]; then
            echo "$target already exists." >&2
            exit 1
        fi
        # Everyone's data and password hashes are in it: keep it to this user.
        (umask 077 && cli export "$name" > "$target.part")
        mv "$target.part" "$target"
        echo "Saved $target"
        ;;
    import)
        file=$(absolute "${1:?Usage: backup.sh import <file>}")
        cli import - < "$file"
        ;;
    restore)
        target=${1:?Usage: backup.sh restore <backup|file> [-y]}
        shift
        yes=false
        for option in "$@"; do
            case "$option" in
                -y|--yes) yes=true ;;
                *) echo "Unknown restore option: $option" >&2; exit 2 ;;
            esac
        done
        name=$target
        if [[ -f "$(absolute "$target")" ]]; then
            # A file on the host joins the server's list first; its name is the first word.
            name=$(cli import - < "$(absolute "$target")" | awk 'NR == 1 { print $1 }')
        fi
        cli inspect "$name"
        if ! $yes && ! confirm "Stop Dial and restore this backup?"; then
            echo "Cancelled."
            exit 1
        fi
        # Nothing may write to the database while its tables are replaced.
        docker compose stop "$app_service"
        if docker compose run --rm -T "$app_service" node dist/backups/cli.mjs restore "$name" --yes; then
            docker compose up -d --no-deps --wait "$app_service"
            echo "Dial is running with the restored data. Devices re-sync on their own."
        else
            echo "The restore failed. Starting Dial as it was." >&2
            docker compose up -d --no-deps --wait "$app_service" || true
            exit 1
        fi
        ;;
    *)
        echo "Unknown command: $command" >&2
        usage >&2
        exit 2
        ;;
esac
