#!/usr/bin/env bash
# Updates a production deployment, backing up its database first. See docs/deployment.md.
#
#   ./update.sh [--skip-backup]
#
# Copy it and backup.sh next to the Compose file. It pulls and replaces only Dial's own service, so
# Postgres, Electric and any other app in the same file keep running. In a checkout that builds
# Dial itself (docker-compose.build.yml), it builds the source as it is there.
set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

skip_backup=false
case "${1:-}" in
    '') ;;
    --skip-backup) skip_backup=true ;;
    *) echo "Usage: update.sh [--skip-backup]" >&2; exit 2 ;;
esac

# Compose itself knows which files to use, from COMPOSE_FILE in .env or by their usual names.
is_deployment() {
    local file
    for file in "$1"/{compose,docker-compose}.{yaml,yml} "$1/compose.dial.yaml"; do
        [[ -f "$file" ]] && return 0
    done
    grep -qs '^COMPOSE_FILE=' "$1/.env"
}

compose_dir=${DIAL_COMPOSE_DIR:-}
for dir in "$script_dir" "$script_dir/.."; do
    if [[ -z "$compose_dir" ]] && is_deployment "$dir"; then compose_dir=$dir; fi
done
if [[ -z "$compose_dir" ]]; then
    echo "No Compose file beside this script or above it. Set DIAL_COMPOSE_DIR." >&2
    exit 1
fi
cd "$compose_dir"
compose_dir=$PWD

# A deployment with other apps calls the service `dial` and says so once, in .env.
if [[ -z "${DIAL_APP_SERVICE:-}" && -f .env ]]; then
    DIAL_APP_SERVICE=$(sed -n 's/^DIAL_APP_SERVICE=//p' .env | tail -n 1)
fi
app_service=${DIAL_APP_SERVICE:-app}
export DIAL_COMPOSE_DIR=$compose_dir DIAL_APP_SERVICE=$app_service

container=$(docker compose ps -a -q "$app_service")
image=""
if [[ -n "$container" ]]; then image=$(docker inspect --format '{{.Image}}' "$container"); fi
if [[ -z "$container" ]]; then
    echo "Dial has no container here, so this makes no backup. If there is data from before, the new"
    echo "version backs it up itself, unless DIAL_UPDATE_BACKUPS is false."
elif $skip_backup; then
    echo "Skipping the backup."
else
    # Made by the version that wrote the data, also when that is stopped and .env names the next
    # one already. If it fails the update stops here, with Dial still as it was.
    echo "Backing up the database..."
    DIAL_IMAGE=$image "$script_dir/backup.sh" create --kind update
fi
previous=""
if [[ -n "$image" ]]; then
    previous=$(docker image inspect --format '{{join .RepoDigests " "}}' "$image" 2>/dev/null | cut -d ' ' -f 1) || true
fi

echo "Pulling the image..."
docker compose pull --ignore-buildable "$app_service"

echo "Starting Dial..."
if ! docker compose up -d --no-deps --build --wait "$app_service"; then
    echo "Dial did not start. Its log says why: docker compose logs $app_service" >&2
    echo "docs/deployment.md has how to go back.${previous:+ It ran $previous before.}" >&2
    exit 1
fi
echo "Dial is up to date.${previous:+ It ran $previous before.}"
