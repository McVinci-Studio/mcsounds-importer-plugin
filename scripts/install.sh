#!/bin/sh
# Copies the plugin into DaVinci Resolve's plugin folder on macOS.
set -eu

id=com.mcvincistudio.mcsoundsimporter
destination="${1:-/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins}"
here="$(cd "$(dirname "$0")" && pwd)"
# In the release download the plugin folder sits next to this script. In the repository it is one level up.
source="$here/$id"
[ -d "$source" ] || source="$(dirname "$here")"
target="$destination/$id"

if [ ! -f "$source/manifest.xml" ]; then
    echo "The plugin files are missing. Unpack the whole ZIP first, then run the installer again." >&2
    exit 1
fi

rm -rf "$target"
mkdir -p "$target"
for item in manifest.xml package.json main.js preload.js lib ui assets; do
    cp -R "$source/$item" "$target/"
done

echo "Installed to $target"
echo "Restart DaVinci Resolve Studio, then open Workspace > Workflow Integrations > MCSounds Importer."
