param([Parameter(Mandatory)][string]$Resources, [switch]$Resume, [string]$PreviousResources)
$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'A implantação dos serviços exige uma sessão administrativa.'
}
$mysqlRoot = Join-Path $Resources 'lanServer/mysql'
$mysql = Join-Path $mysqlRoot 'bin/mysqld.exe'
$node = Join-Path $Resources 'printerInstall/node/node.exe'
$nssm = Join-Path $Resources 'printerInstall/nssm.exe'
$api = Join-Path $Resources 'lanServer/api'
$launcher = Join-Path $PSScriptRoot 'start-local-api.cjs'
. (Join-Path $PSScriptRoot 'service-relocation.ps1')
foreach ($file in @($mysql,$node,$nssm,$launcher,(Join-Path $api 'index.js'),(Join-Path $api 'node_modules/mysql2/package.json'))) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Componente ausente: $file" }
}
function Enable-MovyoDiscovery {
  $name = 'MovyoLanDiscovery'
  $rule = Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
  if (!$rule) {
    New-NetFirewallRule -Name $name -DisplayName 'Movyo - descoberta local' -Direction Inbound -Protocol UDP -LocalPort 17634 -RemoteAddress LocalSubnet -Profile Private,Domain -Program $node -Action Allow | Out-Null
  } else { $rule | Get-NetFirewallApplicationFilter | Set-NetFirewallApplicationFilter -Program $node | Out-Null }
  Get-NetFirewallRule -Name 'MovyoLanHttps' -ErrorAction SilentlyContinue |
    Get-NetFirewallApplicationFilter | Set-NetFirewallApplicationFilter -Program $node | Out-Null
}
function Enable-MovyoLanHttpsMaintenance {
  $script = Join-Path $PSScriptRoot 'maintain-lan-https.ps1'
  $powerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $argsForTask = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -Node "{1}"' -f $script, $node
  $action = New-ScheduledTaskAction -Execute $powerShell -Argument $argsForTask
  $triggers = @(
    (New-ScheduledTaskTrigger -AtStartup),
    (New-ScheduledTaskTrigger -Once -At (Get-Date).AddSeconds(15) -RepetitionInterval (New-TimeSpan -Minutes 1))
  )
  $options = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName 'MovyoLanHttpsMaintenance' -User 'SYSTEM' -RunLevel Highest -Action $action -Trigger $triggers -Settings $options -Force | Out-Null
}
$dbService = 'MovyoLanMySQL'
$apiService = 'MovyoLanApi'
$state = Join-Path $env:ProgramData 'MovyoFood/LanServer'
$data = Join-Path $state 'mysql'
$config = Join-Path $state 'config.json'
$init = Join-Path $state 'initialize.sql'
function Move-InstalledServices {
  $changes = foreach ($name in @($apiService, $dbService)) {
    $key = 'HKLM:\SYSTEM\CurrentControlSet\Services\' + $name
    $image = (Get-ItemProperty -LiteralPath $key).ImagePath
    $parameters = Get-ItemProperty -LiteralPath ($key + '\Parameters')
    $relative = if ($name -eq $apiService) { 'printerInstall\node\node.exe' } else { 'lanServer\mysql\bin\mysqld.exe' }
    $options = @{
      ImagePath=$image; Parameters=$parameters; Resources=$Resources; PreviousResources=$PreviousResources
      State=$state; ApplicationPath=$relative
    }
    $move = Get-MovyoServiceRelocation @options
    if ($move.ImagePath -ne $image -or $move.Application -ne $parameters.Application -or
        $move.Arguments -ne $parameters.AppParameters) {
      [pscustomobject]@{ Name=$name; Key=$key+'\Parameters'; Move=$move }
    }
  }
  if (!$changes) { return }
  Stop-Service $apiService
  Stop-Service $dbService
  foreach ($change in $changes) {
    $registered = Get-CimInstance Win32_Service -Filter "Name='$($change.Name)'"
    $result = Invoke-CimMethod -InputObject $registered -MethodName Change -Arguments @{ PathName=$change.Move.ImagePath }
    if ($result.ReturnValue -ne 0) { throw "Não foi possível atualizar o caminho do serviço $($change.Name)." }
    Set-ItemProperty -LiteralPath $change.Key -Name Application -Value $change.Move.Application
    Set-ItemProperty -LiteralPath $change.Key -Name AppParameters -Value $change.Move.Arguments
  }
}
if ((Get-Service $dbService -ErrorAction SilentlyContinue) -or (Get-Service $apiService -ErrorAction SilentlyContinue)) {
  if (-not ((Get-Service $dbService -ErrorAction SilentlyContinue) -and
            (Get-Service $apiService -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath $config))) {
    throw 'Instalação anterior incompleta. Revise os serviços antes de continuar.'
  }
  Move-InstalledServices
  Start-Service $dbService
  Enable-MovyoDiscovery
  Restart-Service $apiService
  Enable-MovyoLanHttpsMaintenance
  return
}
foreach ($port in @(33407,17630)) {
  if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    throw "A porta $port já está ocupada."
  }
}
$hasData = Test-Path -LiteralPath $data
if ($hasData -and (-not $Resume -or -not (Test-Path -LiteralPath $config))) {
  throw 'Já existe um diretório de banco, que deve ser preservado.'
}
New-Item -ItemType Directory -Path $state -Force | Out-Null
& icacls.exe $state /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Falha ao proteger o diretório de dados.' }
function New-Secret {
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}
function Invoke-Nssm([string[]]$Arguments) {
  & $nssm @Arguments | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Falha ao configurar o serviço: $($Arguments[0])." }
}
function Set-ServiceArguments([string]$Name,[string]$Arguments) {
  $key = 'HKLM:\SYSTEM\CurrentControlSet\Services\' + $Name + '\Parameters'
  New-ItemProperty -LiteralPath $key -Name AppParameters -Value $Arguments -PropertyType ExpandString -Force | Out-Null
}
if (-not $hasData) {
$settings = @{ dbPassword = (New-Secret); jwtSecret = (New-Secret) }
$settings | ConvertTo-Json | Set-Content -LiteralPath $config -Encoding UTF8
& $mysql '--no-defaults' "--basedir=$mysqlRoot" "--datadir=$data" '--initialize-insecure' '--console'
if ($LASTEXITCODE -ne 0) { throw 'O MySQL não inicializou o banco.' }
[IO.File]::WriteAllLines($init, @(
  "ALTER USER 'root'@'localhost' IDENTIFIED BY '$(New-Secret)';"
  'CREATE DATABASE IF NOT EXISTS movyo_local CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'
  "CREATE USER IF NOT EXISTS 'movyo_local'@'localhost' IDENTIFIED BY '$($settings.dbPassword)';"
  "GRANT ALL ON movyo_local.* TO 'movyo_local'@'localhost';"
), [Text.Encoding]::ASCII)
} elseif (Test-Path -LiteralPath $init) {
  $sql = [IO.File]::ReadAllText($init).Replace('CREATE DATABASE movyo_local','CREATE DATABASE IF NOT EXISTS movyo_local').
    Replace("CREATE USER 'movyo_local'","CREATE USER IF NOT EXISTS 'movyo_local'")
  [IO.File]::WriteAllText($init,$sql,[Text.Encoding]::ASCII)
}
$dbArgs = '--no-defaults --console --basedir="{0}" --datadir="{1}" --port=33407 --bind-address=127.0.0.1 --mysqlx=OFF --skip-log-bin' -f $mysqlRoot,$data
$added = @()
try {
  Invoke-Nssm @('install',$dbService,$mysql)
  $added += $dbService
  $initialDbArgs = if (Test-Path -LiteralPath $init) { '{0} --init-file="{1}"' -f $dbArgs,$init } else { $dbArgs }
  Set-ServiceArguments $dbService $initialDbArgs
  Invoke-Nssm @('set',$dbService,'AppDirectory',$state)
  Invoke-Nssm @('set',$dbService,'AppStderr',(Join-Path $state 'mysql.log'))
  Start-Service $dbService
  Invoke-Nssm @('install',$apiService,$node)
  $added += $apiService
  Set-ServiceArguments $apiService ('"{0}" "{1}" "{2}"' -f $launcher,$config,$api)
  Invoke-Nssm @('set',$apiService,'AppDirectory',$state)
  Invoke-Nssm @('set',$apiService,'AppExit','Default','Restart')
  Invoke-Nssm @('set',$apiService,'DependOnService',$dbService)
  Invoke-Nssm @('set',$apiService,'AppStdout',(Join-Path $state 'api.log'))
  Invoke-Nssm @('set',$apiService,'AppStderr',(Join-Path $state 'api-error.log'))
  Start-Service $apiService
  Enable-MovyoDiscovery
  $ready = $null
  for ($i = 0; $i -lt 40; $i++) {
    try { $ready = Invoke-RestMethod -Uri 'http://127.0.0.1:17630/api/ready' -TimeoutSec 2 } catch {}
    if ($ready.ok -eq $true -and $ready.database -eq 'ready') { break }
    Start-Sleep -Seconds 1
  }
  if ($ready.ok -ne $true -or $ready.database -ne 'ready') { throw 'API ou banco indisponível após instalar os serviços.' }
  Set-ServiceArguments $dbService $dbArgs
  if (Test-Path -LiteralPath $init) { Remove-Item -LiteralPath $init -Force }
  Enable-MovyoLanHttpsMaintenance
} catch {
  foreach ($name in @($apiService,$dbService)) {
    if ($added -contains $name) {
      Stop-Service $name -ErrorAction SilentlyContinue
      & $nssm remove $name confirm | Out-Null
    }
  }
  throw
}
