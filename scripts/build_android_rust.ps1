$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (!(Test-Path rust/src/frb_generated.rs)) {throw 'FRB_CODEGEN_REQUIRED'}
if (!$env:ANDROID_NDK_HOME -or !$env:ANDROID_MIN_API) {throw 'Set actual ANDROID_NDK_HOME and ANDROID_MIN_API'}
$bin=Join-Path $env:ANDROID_NDK_HOME 'toolchains/llvm/prebuilt/windows-x86_64/bin'
$triples=@(
 @('aarch64-linux-android','arm64-v8a','aarch64-linux-android'),
 @('armv7-linux-androideabi','armeabi-v7a','armv7a-linux-androideabi'),
 @('x86_64-linux-android','x86_64','x86_64-linux-android')
)
foreach($t in $triples) {
 $target=$t[0]; $abi=$t[1]; $prefix=$t[2]
 rustup target add $target
 if($LASTEXITCODE -ne 0){throw 'rustup target failed'}
 $linker=Join-Path $bin "$prefix$($env:ANDROID_MIN_API)-clang.cmd"
 if (!(Test-Path $linker)){throw 'NDK linker missing'}
 $upper=$target.ToUpper().Replace('-','_')
 $lower=$target.Replace('-','_')
 Set-Item -Path "Env:CARGO_TARGET_${upper}_LINKER" -Value $linker
 Set-Item -Path "Env:CC_$lower" -Value $linker
 Set-Item -Path "Env:AR_$lower" -Value (Join-Path $bin 'llvm-ar.exe')
 cargo build --locked --release --target $target --manifest-path rust/Cargo.toml
 if($LASTEXITCODE -ne 0){throw 'cargo failed'}
 $dest="android/app/src/main/jniLibs/$abi"
 New-Item -ItemType Directory -Force $dest | Out-Null
 Copy-Item "rust/target/$target/release/libvexo_olm_bridge.so" $dest -Force
}
