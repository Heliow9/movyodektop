param(
  [Parameter(Mandatory)][ValidateSet('backup','restore')][string]$Action,
  [Parameter(Mandatory)][string]$BackupPath
)
$ErrorActionPreference = 'Stop'
$state = Join-Path $env:ProgramData 'MovyoFood/LanServer'
$data = Join-Path $state 'mysql'
$config = Join-Path $state 'config.json'
$scratch = Join-Path $state ('backup-work-' + [Guid]::NewGuid().ToString('N'))
$previous = Join-Path $state ('mysql-before-restore-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N'))
$resources = Split-Path -Parent $PSScriptRoot
$node = Join-Path $resources 'printerInstall/node/node.exe'
$codec = Join-Path $PSScriptRoot 'database-backup.cjs'
$tar = Join-Path $env:SystemRoot 'System32/tar.exe'
$dbService = 'MovyoLanMySQL'
$apiService = 'MovyoLanApi'

function Stop-Database {
  Stop-Service -Name $apiService
  Stop-Service -Name $dbService
}
function Start-Database {
  Start-Service -Name $dbService
  Start-Service -Name $apiService
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
      $ready = Invoke-RestMethod -Uri 'http://127.0.0.1:17630/api/ready' -TimeoutSec 2
      if ($ready.service -eq 'movyo-api' -and $ready.database -eq 'ready') { return }
    } catch {}
    Start-Sleep -Seconds 1
  }
  throw 'A API local nao confirmou que o banco voltou.'
}

$lock = $null
$exitCode = 0
try {
  $target = [IO.Path]::GetFullPath($BackupPath)
  if ($target -notmatch '^[a-zA-Z]:\\' -or [IO.Path]::GetExtension($target) -ne '.movyobkp' -or
      $target.StartsWith($state + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Selecione um arquivo .movyobkp fora do diretorio do servidor.'
  }
  foreach ($file in @($config, $tar, $node, $codec, (Join-Path $data 'mysql.ibd'))) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Instalacao local incompleta.' }
  }
  Get-Service -Name $dbService, $apiService | Out-Null
  $lock = [IO.File]::Open((Join-Path $state 'database-maintenance.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
  $settings = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
  if ($Action -eq 'restore' -and ($settings.operationSync -or (Test-Path (Join-Path $state 'operation-sync.json')))) { exit 10 }
  if ($Action -eq 'backup' -and [IO.File]::Exists($target)) { exit 12 }
  New-Item -ItemType Directory -Path $scratch | Out-Null
  $archive = Join-Path $scratch 'mysql.tar.gz'
  if ($Action -eq 'backup') {
    try {
      Stop-Database
      & $tar -czf $archive -C $state mysql
      if ($LASTEXITCODE -ne 0) { throw 'Falha ao compactar o banco.' }
    } finally {
      Start-Database
    }
    $sealed = Join-Path $scratch 'backup.movyobkp'
    & $node $codec seal $config $archive $sealed
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao proteger a copia.' }
    [IO.File]::Copy($sealed, $target, $false)
  } else {
    & $node $codec open $config $target $archive
    if ($LASTEXITCODE -ne 0) { exit 11 }
    & $tar -xzf $archive -C $scratch
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao extrair a copia.' }
    $candidate = Join-Path $scratch 'mysql'
    if (!(Test-Path -LiteralPath (Join-Path $candidate 'mysql.ibd') -PathType Leaf)) { exit 11 }
    $replaced = $false
    try {
      Stop-Database
      [IO.Directory]::Move($data, $previous)
      [IO.Directory]::Move($candidate, $data)
      $replaced = $true
      Start-Database
    } catch {
      if (Test-Path -LiteralPath $previous -PathType Container) {
        Stop-Database
        if ($replaced) { [IO.Directory]::Move($data, (Join-Path $scratch 'rejected-mysql')) }
        [IO.Directory]::Move($previous, $data)
      }
      Start-Database
      throw
    }
  }
} catch {
  $exitCode = 1
  if ($lock) {
    Add-Content -LiteralPath (Join-Path $state 'database-maintenance.log') -Value ("{0:o} {1}: {2}" -f (Get-Date), $Action, $_.Exception.Message)
  }
} finally {
  if ($lock) { $lock.Dispose() }
  $root = [IO.Path]::GetFullPath($state).TrimEnd('\') + '\'
  $resolved = [IO.Path]::GetFullPath($scratch)
  if ($resolved.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and
      (Test-Path -LiteralPath $resolved -PathType Container)) {
    Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue
  }
}
exit $exitCode
