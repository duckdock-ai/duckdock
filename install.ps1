param(
  [string]$Version = "",
  [string]$Dir = $(if ($env:DUCKDOCK_DIR) { $env:DUCKDOCK_DIR } else { Join-Path $env:LOCALAPPDATA 'DuckDock' }),
  [switch]$NoModifyPath
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Releases = if ($env:DUCKDOCK_RELEASES) { $env:DUCKDOCK_RELEASES } else { 'https://github.com/duckdock-ai/duckdock/releases' }
$Download = $env:DUCKDOCK_DOWNLOAD_URL
$Bundle = 'DuckDock-source.tar.gz'
$Sums = 'SHA256SUMS'
$BunNeeded = [version]'1.5.0'
$KeepVersions = 2

function Step([string]$Text) { Write-Host "-> $Text" }
function Fail([string]$Text, [string]$Next = '') {
  Write-Host "DuckDock was not installed: $Text" -ForegroundColor Red
  if ($Next) { Write-Host "Next step: $Next" }
  throw "DuckDock was not installed: $Text"
}

function Get-Sha256([string]$Path) {
  $stream = [IO.File]::OpenRead($Path)
  try {
    $hasher = [Security.Cryptography.SHA256]::Create()
    return ([BitConverter]::ToString($hasher.ComputeHash($stream)) -replace '-', '').ToLowerInvariant()
  } finally { $stream.Dispose() }
}

function Find-Bun {
  $onPath = Get-Command bun -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  $bunHome = if ($env:BUN_INSTALL) { $env:BUN_INSTALL } else { Join-Path $env:USERPROFILE '.bun' }
  $candidate = Join-Path $bunHome 'bin\bun.exe'
  if (Test-Path $candidate) { return $candidate }
  return $null
}

function Test-BunFits([string]$Bun) {
  try { return [version]((& $Bun --version).Trim() -replace '-.*$', '') -ge $BunNeeded } catch { return $false }
}

if (-not [Environment]::Is64BitOperatingSystem) { Fail 'DuckDock needs 64-bit Windows.' }
$Tar = Join-Path $env:SystemRoot 'System32\tar.exe'
if (-not (Test-Path $Tar)) { Fail 'tar.exe is not found; it ships with Windows 10 1803 and later.' }

$Bun = Find-Bun
if (-not $Bun) {
  Step 'Installing Bun, which DuckDock runs on'
  Invoke-RestMethod 'https://bun.sh/install.ps1' | Invoke-Expression
  $Bun = Find-Bun
  if (-not $Bun) { Fail 'Bun was installed but is not found.' 'install Bun from https://bun.sh, then run this again' }
} elseif (-not (Test-BunFits $Bun)) {
  Step 'Upgrading Bun to the version DuckDock needs'
  & $Bun upgrade | Out-Null
}
if (-not (Test-BunFits $Bun)) { Fail "Bun $(& $Bun --version) is too old: DuckDock needs $BunNeeded or newer." 'bun upgrade' }

if (-not $Download) {
  if (-not $Version) {
    $location = $null
    try {
      $request = [Net.HttpWebRequest]::Create("$Releases/latest")
      $request.AllowAutoRedirect = $false
      $response = $request.GetResponse()
      $location = $response.Headers['Location']
      $response.Close()
    } catch { $location = $null }
    if ("$location" -match '/tag/([^/?#]+)$') { $Version = $Matches[1] } else { Fail 'there is no stable release to install yet.' 'pass -Version vX.Y.Z' }
  }
  $Download = "$Releases/download/$Version"
}

$Work = Join-Path ([IO.Path]::GetTempPath()) ("duckdock-install-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $Work | Out-Null
try {
  Step "Downloading DuckDock $(if ($Version) { $Version } else { "from $Download" })"
  Invoke-WebRequest -Uri "$Download/$Sums" -OutFile (Join-Path $Work $Sums) -UseBasicParsing
  Invoke-WebRequest -Uri "$Download/$Bundle" -OutFile (Join-Path $Work $Bundle) -UseBasicParsing
  $expected = $null
  foreach ($line in Get-Content (Join-Path $Work $Sums)) {
    $parts = $line.Trim() -split '\s+'
    if ($parts.Count -ge 2 -and $parts[1].TrimStart('*') -eq $Bundle) { $expected = $parts[0].ToLowerInvariant() }
  }
  if (-not $expected) { Fail "the release lists no checksum for $Bundle." }
  if ((Get-Sha256 (Join-Path $Work $Bundle)) -ne $expected) { Fail 'the download does not match the checksum the release published.' 'run this again; if it repeats, report it' }
  Step 'The download matches the release checksum'

  $versions = Join-Path $Dir 'versions'
  New-Item -ItemType Directory -Force -Path $versions | Out-Null
  $incoming = Join-Path $versions ".incoming-$PID"
  if (Test-Path $incoming) { Remove-Item -Recurse -Force $incoming }
  New-Item -ItemType Directory -Path $incoming | Out-Null
  & $Tar -xzf (Join-Path $Work $Bundle) -C $incoming
  if ($LASTEXITCODE -ne 0) { Fail 'the download could not be unpacked.' }
  $release = (Get-Content (Join-Path $incoming 'package.json') -Raw | ConvertFrom-Json).version
  if (-not $release) { Fail 'the download has no version in package.json.' }
  $target = Join-Path $versions $release
  $current = Join-Path $Dir 'current'
  $link = Get-Item -LiteralPath $current -Force -ErrorAction SilentlyContinue
  $currentTarget = if ($link) { "$($link.Target)" } else { $null }
  if ((Test-Path $target) -and ("$currentTarget" -eq $target)) {
    Remove-Item -Recurse -Force $incoming
    Write-Host "DuckDock $release is already installed in $Dir."
  } else {
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
    Move-Item $incoming $target
    Push-Location $target
    try {
      Step 'Installing dependencies'
      & $Bun install --frozen-lockfile | Out-Null
      if ($LASTEXITCODE -ne 0) { Fail 'the dependencies could not be installed.' }
      Step 'Building the interface'
      & $Bun run --filter '@duckdock/web' build | Out-Null
      if ($LASTEXITCODE -ne 0) { Fail 'the interface could not be built.' }
    } finally { Pop-Location }
    if ($link) { $link.Delete() }
    New-Item -ItemType Junction -Path $current -Target $target | Out-Null
  }

  Get-ChildItem $versions -Directory | Where-Object { -not $_.Name.StartsWith('.') -and $_.Name -ne $release } |
    Sort-Object LastWriteTime -Descending | Select-Object -Skip ($KeepVersions - 1) | Remove-Item -Recurse -Force

  $bin = Join-Path $Dir 'bin'
  New-Item -ItemType Directory -Force -Path $bin | Out-Null
  $launcher = Join-Path $bin 'duckdock.cmd'
  Set-Content -Path $launcher -Encoding ASCII -Value "@echo off`r`n`"$Bun`" `"$current\cli\bin\duckdock.mjs`" %*"
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $entries = @($userPath -split ';' | Where-Object { $_ })
  if ($entries -notcontains $bin) {
    if ($NoModifyPath) {
      Write-Host "Add $bin to PATH to run duckdock from anywhere."
    } else {
      [Environment]::SetEnvironmentVariable('Path', (@($bin) + $entries) -join ';', 'User')
      Write-Host "Added $bin to your PATH; open a new terminal for it to take effect."
    }
  }
  if (($env:Path -split ';') -notcontains $bin) { $env:Path = "$bin;$env:Path" }

  Write-Host ''
  Write-Host "DuckDock $release is installed in $Dir."
  Write-Host 'Next step: duckdock'
} finally {
  Remove-Item -Recurse -Force $Work -ErrorAction SilentlyContinue
}
