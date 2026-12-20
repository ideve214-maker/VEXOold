#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(uname -s)" = Darwin || { echo 'macOS/Xcode required' >&2; exit 1; }
test -f rust/src/frb_generated.rs || { echo FRB_CODEGEN_REQUIRED >&2; exit 1; }
: "${IPHONEOS_DEPLOYMENT_TARGET:?set existing iOS deployment target}"
export IPHONEOS_DEPLOYMENT_TARGET
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
for target in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
 cargo build --release --locked --manifest-path rust/Cargo.toml --target "$target"
done
mkdir -p ios/stage5/simulator
lipo -create rust/target/aarch64-apple-ios-sim/release/libvexo_olm_bridge.a  rust/target/x86_64-apple-ios/release/libvexo_olm_bridge.a  -output ios/stage5/simulator/libvexo_olm_bridge.a
# Never overwrite an existing signed framework; use a fresh build output.
sdk=ios/stage5/VexoOlm.xcframework
test ! -e "$sdk" || { echo 'Remove stale unsigned build output explicitly' >&2; exit 1; }
xcodebuild -create-xcframework  -library rust/target/aarch64-apple-ios/release/libvexo_olm_bridge.a  -library ios/stage5/simulator/libvexo_olm_bridge.a -output "$sdk"
