param([Parameter(Mandatory)][string]$PreviousDirectory)
$ErrorActionPreference = 'Stop'
$parent = Split-Path -Parent $PreviousDirectory
if ((Split-Path -Leaf $PreviousDirectory) -ne 'MV Sistemas' -or
    (Split-Path -Leaf $parent) -ne 'Movyo Food') { return }
$role = Join-Path $env:ProgramData 'MovyoFood/movyo-installation.json'
if (!(Test-Path -LiteralPath $role) -or
    (Get-Content -LiteralPath $role -Raw | ConvertFrom-Json).role -ne 'server') { return }

. (Join-Path $PSScriptRoot 'service-relocation.ps1')
$resources = Join-Path $PreviousDirectory 'resources'
$oldResources = Join-Path $parent 'resources'
$state = Join-Path $env:ProgramData 'MovyoFood/LanServer'
$registered = @(Get-Service -Name MovyoLanApi,MovyoLanMySQL -ErrorAction SilentlyContinue)
if (!$registered.Count) { return }
if ($registered.Count -ne 2 -or !(Test-Path -LiteralPath (Join-Path $state 'config.json'))) {
  throw 'A instalação anterior do servidor está incompleta.'
}
$changes = foreach ($service in $registered) {
  $key = 'HKLM:\SYSTEM\CurrentControlSet\Services\' + $service.Name
  $image = (Get-ItemProperty -LiteralPath $key).ImagePath
  $parameters = Get-ItemProperty -LiteralPath ($key+'\Parameters')
  $relative = if ($service.Name -eq 'MovyoLanApi') { 'printerInstall\node\node.exe' } else { 'lanServer\mysql\bin\mysqld.exe' }
  $options = @{
    ImagePath=$image; Parameters=$parameters; Resources=$resources; PreviousResources=$oldResources
    State=$state; ApplicationPath=$relative
  }
  $change = Get-MovyoServiceRelocation @options
  if ($image.Trim('"') -ne $change.ImagePath.Trim('"') -or $parameters.Application -ne $change.Application -or
      $parameters.AppParameters -ne $change.Arguments) {
    if (!(Test-Path -LiteralPath $change.ImagePath.Trim('"') -PathType Leaf) -or
        !(Test-Path -LiteralPath $change.Application -PathType Leaf)) { throw 'Binários da instalação anterior ausentes.' }
    [pscustomobject]@{ Name=$service.Name; Key=$key+'\Parameters'; Change=$change; Status=$service.Status }
  }
}
if (!$changes) { return }
if (@($registered | Where-Object Status -ne 'Stopped').Count) {
  throw 'A instalação anterior usa um caminho incorreto com os serviços em execução.'
}
foreach ($item in $changes) {
  $service = Get-CimInstance Win32_Service -Filter "Name='$($item.Name)'"
  $result = Invoke-CimMethod -InputObject $service -MethodName Change -Arguments @{ PathName=$item.Change.ImagePath }
  if ($result.ReturnValue -ne 0) { throw "Não foi possível preparar $($item.Name) para a atualização." }
  Set-ItemProperty -LiteralPath $item.Key -Name Application -Value $item.Change.Application
  Set-ItemProperty -LiteralPath $item.Key -Name AppParameters -Value $item.Change.Arguments
}
