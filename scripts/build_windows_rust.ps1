param([ValidateSet('x86_64-pc-windows-msvc','aarch64-pc-windows-msvc')][string]$Target='x86_64-pc-windows-msvc')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (!(Test-Path rust/src/frb_generated.rs)){throw 'FRB_CODEGEN_REQUIRED'}
rustup target add $Target
if($LASTEXITCODE -ne 0){throw 'rustup target failed'}
cargo build --release --locked --target $Target --manifest-path rust/Cargo.toml
if($LASTEXITCODE -ne 0){throw 'cargo build failed'}
New-Item -ItemType Directory -Force windows/stage5/native | Out-Null
Copy-Item "rust/target/$Target/release/vexo_olm_bridge.dll" windows/stage5/native/ -Force
Write-Output 'Build Flutter Windows after adding stage5 install include in windows/CMakeLists.txt'
