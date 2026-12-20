#!/bin/sh
# Copies the plugin into DaVinci Resolve's plugin folder on macOS.
set -eu

destination="${1:-/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins}"
source="$(cd "$(dirname "$0")/.." && pwd)"
target="$destination/com.mcvincistudio.mcsoundsimporter"

rm -rf "$target"
mkdir -p "$target"
for item in manifest.xml package.json main.js preload.js lib ui assets; do
    cp -R "$source/$item" "$target/"
done

echo "Installed to $target"
echo "Restart DaVinci Resolve Studio, then open Workspace > Workflow Integrations > MCSounds Importer."
