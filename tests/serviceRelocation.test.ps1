$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'lanSetup/service-relocation.ps1')
$old = 'C:\Program Files\Movyo Food\resources'
$new = 'C:\Program Files\MV Sistemas\resources'
$state = 'C:\ProgramData\MovyoFood\LanServer'
$node = 'printerInstall\node\node.exe'
$nssm = 'printerInstall\nssm.exe'
$settings = @{
  Application = "$old\$node"; AppDirectory = $state
  AppParameters = ('"{0}\lanSetup\start-local-api.cjs" "{1}\config.json" "{0}\lanServer\api"' -f $old,$state)
}
$options = @{
  ImagePath = ('"' + "$old\$nssm" + '"'); Parameters = $settings
  Resources = $new; PreviousResources = $old; State = $state; ApplicationPath = $node
}
$job = Get-MovyoServiceRelocation @options
if ($job.ImagePath -ne ('"' + "$new\$nssm" + '"') -or $job.Application -ne "$new\$node" -or
    $job.Arguments -notlike "*$state\config.json*" -or $job.Arguments -like "*$old*") { throw 'Migração inválida.' }
$settings.AppDirectory = 'C:\outro-banco'
$rejected = $false
try { Get-MovyoServiceRelocation @options } catch { $rejected = $true }
if (!$rejected) { throw 'Um serviço externo foi aceito.' }
'Migração dos serviços preservou o estado em ProgramData e rejeitou um serviço externo.'
