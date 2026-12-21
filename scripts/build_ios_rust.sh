#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(uname -s)" = Darwin || { echo 'macOS/Xcode required' >&2; exit 1; }
test -f rust/src/frb_generated.rs || { echo FRB_CODEGEN_REQUIRED >&2; exit 1; }
# Never overwrite an existing signed framework; use a fresh build output.
sdk=ios/stage5/VexoOlm.xcframework
test ! -e "$sdk" || { echo 'Remove stale unsigned build output explicitly' >&2; exit 1; }
export IPHONEOS_DEPLOYMENT_TARGET=15.0
targets=(aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios)
(
  cd rust  # Apply rust-toolchain.toml and keep link paths independent of CARGO_TARGET_DIR.
  rustup target add "${targets[@]}"
  for target in "${targets[@]}"; do
    cargo build --release --locked --target-dir target --target "$target"
  done
)
mkdir -p ios/stage5/simulator
lipo -create rust/target/aarch64-apple-ios-sim/release/libvexo_olm_bridge.a  rust/target/x86_64-apple-ios/release/libvexo_olm_bridge.a  -output ios/stage5/simulator/libvexo_olm_bridge.a
lipo ios/stage5/simulator/libvexo_olm_bridge.a -verify_arch arm64 x86_64
lipo rust/target/aarch64-apple-ios/release/libvexo_olm_bridge.a -verify_arch arm64
xcodebuild -create-xcframework  -library rust/target/aarch64-apple-ios/release/libvexo_olm_bridge.a  -library ios/stage5/simulator/libvexo_olm_bridge.a -output "$sdk"

bash tool/stage5/link_ios.sh
