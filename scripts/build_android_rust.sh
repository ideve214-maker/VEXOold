#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -f rust/src/frb_generated.rs || { echo FRB_CODEGEN_REQUIRED >&2; exit 1; }
: "${ANDROID_NDK_HOME:?set to the NDK directory for this Flutter project}"
: "${ANDROID_MIN_API:?set actual minSdk, e.g. 23}"
case "$(uname -s):$(uname -m)" in
 Linux:x86_64) tag=linux-x86_64;;
 Darwin:*) tag=darwin-x86_64;;
 *) echo 'Use Windows NDK PowerShell script' >&2; exit 1;;
esac
bin="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$tag/bin"
for entry in 'aarch64-linux-android:arm64-v8a:aarch64-linux-android'  'armv7-linux-androideabi:armeabi-v7a:armv7a-linux-androideabi'  'x86_64-linux-android:x86_64:x86_64-linux-android'; do
 IFS=: read -r target abi clang <<<"$entry"
 rustup target add "$target"
 linker="$bin/$clang$ANDROID_MIN_API-clang"
 test -f "$linker"
 upper="$(echo "$target" | tr '[:lower:]-' '[:upper:]_')"
 lower="$(echo "$target" | tr '-' '_')"
 env "CARGO_TARGET_${upper}_LINKER=$linker" "CC_$lower=$linker" "AR_$lower=$bin/llvm-ar"   cargo build --locked --release --target "$target" --manifest-path rust/Cargo.toml
 mkdir -p "android/app/src/main/jniLibs/$abi"
 cp "rust/target/$target/release/libvexo_olm_bridge.so" "android/app/src/main/jniLibs/$abi/"
done
