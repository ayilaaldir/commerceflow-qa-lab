#!/usr/bin/env bash
set -euo pipefail
[[ "$(uname -s):$(uname -m)" == "Linux:x86_64" ]]
version=2.4.0
archive="k6-v${version}-linux-amd64.tar.gz"
directory="$RUNNER_TEMP/commerceflow-k6"
mkdir -p "$directory"
curl --fail --silent --show-error --location --retry 2 \
  "https://github.com/grafana/k6/releases/download/v${version}/$archive" \
  --output "$directory/$archive"
printf '%s  %s\n' '5a5ecf23529ccf93135bc7e5b0c1cd5126ecf5f2672e22eed1556a0ab74abb87' \
  "$directory/$archive" | sha256sum --check
tar -xzf "$directory/$archive" -C "$directory"
binary="$directory/k6-v${version}-linux-amd64"
"$binary/k6" version
printf '%s\n' "$binary" >> "$GITHUB_PATH"
