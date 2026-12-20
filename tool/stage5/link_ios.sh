#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$(uname -s)" = Darwin || { echo MACOS_REQUIRED >&2; exit 1; }
for path in ios/stage5/VexoOlmLink.xcconfig ios/stage5/simulator/libvexo_olm_bridge.a rust/target/aarch64-apple-ios/release/libvexo_olm_bridge.a; do
  test -s "$path" || { echo "MISSING $path" >&2; exit 1; }
done
for config in ios/Flutter/{Debug,Release}.xcconfig; do
 grep -Fq '../stage5/Enabled.xcconfig' "$config" || { echo INTEGRATION_REQUIRED >&2; exit 1; }
done
# Only the unsigned static archives enter the link. Don't add the xcframework a second time.
target=ios/stage5/Enabled.xcconfig
line='#include "VexoOlmLink.xcconfig"'
if [[ -e "$target" ]]; then
 [[ "$(cat "$target")" == "$line" ]] || { echo LOCAL_CONFIG_EXISTS >&2; exit 1; }
else
 (set -o noclobber; printf '%s\n' "$line" > "$target")
fi
