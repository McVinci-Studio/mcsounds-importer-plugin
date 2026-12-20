#!/bin/sh
# Builds dist/MCSounds-Importer.zip: the plugin folder Resolve needs, plus the installers.
set -eu
cd "$(dirname "$0")/.."

rm -rf dist
sh scripts/install.sh "$PWD/dist/MCSounds-Importer" >/dev/null
cp scripts/install.cmd scripts/install.ps1 scripts/install.sh dist/MCSounds-Importer/
cd dist
zip -qr MCSounds-Importer.zip MCSounds-Importer
echo "Built dist/MCSounds-Importer.zip"
