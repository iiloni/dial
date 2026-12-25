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

compose_dir=""
for dir in "${DIAL_COMPOSE_DIR:-}" "$script_dir" "$script_dir/.."; do
    [[ -n "$dir" ]] || continue
    for file in compose.yaml compose.yml docker-compose.yaml docker-compose.yml; do
        if [[ -z "$compose_dir" && -f "$dir/$file" ]]; then
            compose_dir=$(cd "$dir" && pwd)
        fi
    done
done
if [[ -z "$compose_dir" ]]; then
    echo "No Compose file beside this script or above it. Set DIAL_COMPOSE_DIR." >&2
    exit 1
fi
cd "$compose_dir"

# A deployment with other apps calls the service `dial` and says so once, in .env.
if [[ -z "${DIAL_APP_SERVICE:-}" && -f .env ]]; then
    DIAL_APP_SERVICE=$(sed -n 's/^DIAL_APP_SERVICE=//p' .env | tail -n 1)
fi
app_service=${DIAL_APP_SERVICE:-app}
export DIAL_COMPOSE_DIR=$compose_dir DIAL_APP_SERVICE=$app_service

container=$(docker compose ps -a -q "$app_service")
if [[ -z "$container" ]]; then
    echo "Dial has not run here yet, so there is nothing to back up."
elif $skip_backup; then
    echo "Skipping the backup."
else
    # Made by the version that wrote the data. If it fails the update stops here, with Dial
    # still running as it was.
    echo "Backing up the database..."
    "$script_dir/backup.sh" create --kind update
fi
previous=""
if [[ -n "$container" ]]; then
    previous=$(docker image inspect --format '{{join .RepoDigests " "}}' \
        "$(docker inspect --format '{{.Image}}' "$container")" 2>/dev/null | cut -d ' ' -f 1) || true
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
