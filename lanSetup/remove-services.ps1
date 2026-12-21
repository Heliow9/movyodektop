param([Parameter(Mandatory)][string]$Resources, [switch]$Upgrade)
$ErrorActionPreference = 'Stop'
$config = Join-Path $env:ProgramData 'MovyoFood/movyo-installation.json'
if (-not (Test-Path -LiteralPath $config)) { return }
if ((Get-Content -Raw -LiteralPath $config | ConvertFrom-Json).role -ne 'server') { return }
$nssm = Join-Path $Resources 'printerInstall/nssm.exe'
foreach ($name in @('MovyoLanApi','MovyoLanMySQL')) {
  if (-not (Get-Service $name -ErrorAction SilentlyContinue)) { continue }
  $serviceNssm = (Get-ItemProperty -LiteralPath ('HKLM:\SYSTEM\CurrentControlSet\Services\' + $name)).ImagePath.Trim('"')
  if ($serviceNssm -ne $nssm) { throw "O serviço $name pertence a outra instalação." }
}
$httpsTask = Get-ScheduledTask -TaskName 'MovyoLanHttpsMaintenance' -ErrorAction SilentlyContinue
if ($httpsTask) {
  Disable-ScheduledTask -InputObject $httpsTask | Out-Null
  $lockPath = Join-Path $env:ProgramData 'MovyoFood/LanServer/database-maintenance.lock'
  $lock = $null
  for ($attempt = 0; $attempt -lt 110; $attempt++) {
    try {
      $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
      break
    } catch [IO.IOException] { Start-Sleep -Seconds 1 }
  }
  if (!$lock) {
    Enable-ScheduledTask -InputObject $httpsTask | Out-Null
    throw 'A manutenção do servidor ainda está em andamento.'
  }
  try {
    Stop-ScheduledTask -InputObject $httpsTask -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -InputObject $httpsTask -Confirm:$false
  } finally { $lock.Dispose() }
}
foreach ($name in @('MovyoLanApi','MovyoLanMySQL')) {
  if (-not (Get-Service $name -ErrorAction SilentlyContinue)) { continue }
  Stop-Service $name
  if ($Upgrade) { continue }
  & $nssm remove $name confirm | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Não foi possível remover $name." }
}
# Preserve o banco e as configurações em ProgramData.

if (-not $Upgrade) {
  Get-NetFirewallRule -Name 'MovyoLanDiscovery' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Get-NetFirewallRule -Name 'MovyoLanHttps' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
}
