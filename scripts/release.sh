#!/usr/bin/env bash
# The release commands. Only `changelog` exists until the release workflows do.
set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
if [[ "${1:-}" == changelog ]]; then
  shift
  exec node "$script_dir/changelog.ts" "$@"
fi
echo "Usage: ./scripts/release.sh changelog [options]" >&2
exit 2
