# Installer for @escacs/stack-cli on Windows (PowerShell 5.1+ / PowerShell 7+).
#
#   irm https://raw.githubusercontent.com/escacs/stack-app/main/install.ps1 | iex
#
# Environment overrides:
#   STACK_CLI_VERSION      version to install (default: latest on npm)
#   STACK_INSTALL_DIR      install root (default: %LOCALAPPDATA%\stack-cli)
#   STACK_BIN_DIR          where to place shims (default: %LOCALAPPDATA%\stack-cli\bin)
#   STACK_NO_AUTO_SKILL    set to 1 to skip `stack-cli skill install --quiet`
#   STACK_NO_NPM_FALLBACK  set to 1 to fail instead of falling back to npm
$ErrorActionPreference = 'Stop'

$Repo = 'escacs/stack-app'
$Pkg = '@escacs/stack-cli'
$MinNodeMajor = 22
$InstallDir = if ($env:STACK_INSTALL_DIR) { $env:STACK_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'stack-cli' }
$BinDir = if ($env:STACK_BIN_DIR) { $env:STACK_BIN_DIR } else { Join-Path $InstallDir 'bin' }

function Say($msg)  { Write-Host "stack-cli: $msg" }
function Warn($msg) { Write-Warning "stack-cli: $msg" }
function Die($msg)  { Write-Error "stack-cli: $msg"; exit 1 }

function Finish($cliCmd) {
  if ($env:STACK_NO_AUTO_SKILL -ne '1') {
    try { & $cliCmd skill install --quiet } catch { Warn 'skill install failed; run `stack-cli skill install` later.' }
  }
  $ver = try { (& $cliCmd --version 2>$null) } catch { $Pkg }
  Say "installed $ver"
  Say 'run `stack-cli setup` to get started (or `stack-cli --help`).'
}

function Invoke-NpmFallback($reason, $ver) {
  if ($env:STACK_NO_NPM_FALLBACK -eq '1') { Die $reason }
  Warn $reason
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Die 'npm is not available for the fallback install. Install Node.js 22+ from https://nodejs.org.'
  }
  $spec = if ($ver) { "$Pkg@$ver" } else { $Pkg }
  Say "falling back to: npm install -g $spec"
  & npm install -g $spec
  if ($LASTEXITCODE -ne 0) { Die "npm install -g $spec failed." }
  $bin = (Get-Command stack-cli -ErrorAction SilentlyContinue).Source
  if (-not $bin) { Die 'npm install finished but stack-cli is not on PATH.' }
  Finish $bin
  exit 0
}

# 1. Require Node.js >= 22
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Die "Node.js >= $MinNodeMajor is required (https://nodejs.org)."
}
$nodeMajor = 0
try { $nodeMajor = [int](& node -p 'process.versions.node.split(".")[0]') } catch { $nodeMajor = 0 }
if ($nodeMajor -lt $MinNodeMajor) {
  $nodeVer = try { & node --version } catch { 'unknown' }
  Die "Node.js >= $MinNodeMajor is required (found $nodeVer)."
}

# Enforce TLS 1.2 on PowerShell 5.1
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.ServicePointManager]::Tls13 } catch {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

$tmpDir = Join-Path ([IO.Path]::GetTempPath()) ("stack-cli-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null

try {
  # 2. Resolve version
  $version = $env:STACK_CLI_VERSION
  if (-not $version) {
    try {
      $meta = Invoke-RestMethod -Uri 'https://registry.npmjs.org/@escacs/stack-cli/latest' -TimeoutSec 15
      $version = $meta.version
    } catch { $version = '' }
  }
  if ($version) { $version = $version.TrimStart('v') }
  if (-not $version -or $version -notmatch '^[0-9A-Za-z.+-]+$') {
    Invoke-NpmFallback "could not determine the latest $Pkg version" ''
  }

  # 3. Download release tarball + optional .sha256
  $tarball = "escacs-stack-cli-$version.tgz"
  $baseUrl = "https://github.com/$Repo/releases/download/cli-v$version"
  $tarPath = Join-Path $tmpDir $tarball
  Say "downloading $Pkg $version"
  try {
    Invoke-WebRequest -Uri "$baseUrl/$tarball" -OutFile $tarPath -UseBasicParsing -TimeoutSec 30
  } catch {
    Invoke-NpmFallback "release asset $baseUrl/$tarball is unavailable" $version
  }

  $shaPath = Join-Path $tmpDir "$tarball.sha256"
  try {
    Invoke-WebRequest -Uri "$baseUrl/$tarball.sha256" -OutFile $shaPath -UseBasicParsing -TimeoutSec 15
    $expected = ((Get-Content $shaPath -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
    $actual = (Get-FileHash -Path $tarPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($expected -ne $actual) {
      Die "checksum mismatch for $tarball (expected $expected, got $actual)"
    }
    Say 'checksum verified'
  } catch {
    if ($_.Exception.Message -like '*checksum mismatch*') { throw }
    Warn "no .sha256 published for $tarball; skipping checksum verification"
  }

  # 4. Extract into $InstallDir\package
  $extractDir = Join-Path $tmpDir 'extract'
  New-Item -ItemType Directory -Force -Path $extractDir, $InstallDir | Out-Null
  & tar.exe -xzf $tarPath -C $extractDir
  if ($LASTEXITCODE -ne 0) { Die 'failed to extract release tarball with tar.exe.' }

  $srcPkg = Join-Path $extractDir 'package'
  $srcEntry = Join-Path $srcPkg 'bin\stack.mjs'
  if (-not (Test-Path $srcEntry)) { Die 'unexpected tarball layout (missing package/bin/stack.mjs)' }

  $destPkg = Join-Path $InstallDir 'package'
  $newPkg = Join-Path $InstallDir 'package.new'
  if (Test-Path $newPkg) { Remove-Item -Recurse -Force $newPkg }
  Move-Item -Path $srcPkg -Destination $newPkg
  if (Test-Path $destPkg) { Remove-Item -Recurse -Force $destPkg }
  Move-Item -Path $newPkg -Destination $destPkg

  # 5. Create .cmd shims in $BinDir (never shadow another `stack` such as Haskell Stack)
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $entry = Join-Path $destPkg 'bin\stack.mjs'
  $shimContent = "@echo off`r`nnode `"$entry`" %*`r`n"
  $stackCliCmd = Join-Path $BinDir 'stack-cli.cmd'
  Set-Content -Path $stackCliCmd -Value $shimContent -Encoding Ascii

  $stackCmd = Join-Path $BinDir 'stack.cmd'
  $existingStack = Get-Command stack -ErrorAction SilentlyContinue
  if (-not $existingStack -or $existingStack.Source -eq $stackCmd) {
    Set-Content -Path $stackCmd -Value $shimContent -Encoding Ascii
  } else {
    Warn "another `stack` is on PATH ($($existingStack.Source)); only `stack-cli` was installed."
  }

  # 6. Add $BinDir to User PATH if missing
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $entries = if ($userPath) { $userPath -split ';' | Where-Object { $_ -ne '' } } else { @() }
  if ($entries -notcontains $BinDir) {
    $newUserPath = ($entries + $BinDir) -join ';'
    [Environment]::SetEnvironmentVariable('Path', $newUserPath, 'User')
    $env:Path = "$BinDir;$env:Path"
    Say "added $BinDir to your User PATH (restart open terminals to pick it up)"
  }

  Finish $stackCliCmd
} finally {
  if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue }
}
