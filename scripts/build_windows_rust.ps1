param([ValidateSet('x86_64-pc-windows-msvc','aarch64-pc-windows-msvc')][string]$Target='x86_64-pc-windows-msvc')
$ErrorActionPreference = 'Stop'
$arch = if ($Target -eq 'aarch64-pc-windows-msvc') { 'arm64' } else { 'x64' }
Push-Location (Join-Path $PSScriptRoot '../rust')
try {
    if (!(Test-Path src/frb_generated.rs)) { throw 'FRB_CODEGEN_REQUIRED' }
    rustup target add $Target
    if ($LASTEXITCODE -ne 0) { throw 'rustup target failed' }
    cargo build --release --locked --target $Target --target-dir target
    if ($LASTEXITCODE -ne 0) { throw 'cargo build failed' }
    $dll = Get-Item "target/$Target/release/vexo_olm_bridge.dll"
    if (!$dll.Length) { throw 'Empty Olm library' }
    $dest = New-Item -ItemType Directory -Force "../windows/stage5/native/$arch"
    Copy-Item $dll.FullName -Destination $dest.FullName -Force
    Write-Output "Run flutter build windows for $arch with VEXO_VERIFY_OLM=1."
} finally {
    Pop-Location
}
