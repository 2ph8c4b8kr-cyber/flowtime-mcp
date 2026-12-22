#!/usr/bin/env bash
# Run on macOS after npm ci.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run check
npm test
npm run build
node scripts/notices.mjs > release/THIRD_PARTY_NOTICES.txt
cp LICENSE release/
cd release
for arch in arm64 x64; do
    name=flowtime-mcp-macos-$arch
    codesign --force --sign - --timestamp=none "$name"
    codesign --verify --strict "$name"
    COPYFILE_DISABLE=1 tar -czf "$name.tar.gz" "$name" LICENSE THIRD_PARTY_NOTICES.txt
done
zip -q -X flowtime-mcp-win-x64.zip flowtime-mcp-win-x64.exe LICENSE THIRD_PARTY_NOTICES.txt
shasum -a 256 flowtime-mcp-macos-{arm64,x64}.tar.gz flowtime-mcp-win-x64.zip > SHA256SUMS
