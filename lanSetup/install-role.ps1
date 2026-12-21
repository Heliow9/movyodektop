param(
  [Parameter(Mandatory)][string]$Resources,
  [string]$PreviousResources,
  [string]$Selection,
  [switch]$EnableLocal,
  [ValidateSet('restaurante', 'varejo')][string]$Business = 'restaurante',
  [string]$ConfigRoot = (Join-Path $env:ProgramData 'MovyoFood')
)

$ErrorActionPreference = 'Stop'
$configPath = Join-Path $ConfigRoot 'movyo-installation.json'
$current = $null
if (Test-Path -LiteralPath $configPath) {
  $current = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
}
$refreshExisting = -not $Selection -and -not $EnableLocal
if ($refreshExisting) {
  if ($current.role -eq 'server') {
    & (Join-Path $PSScriptRoot 'install-services.ps1') -Resources $Resources -PreviousResources $PreviousResources
  }
  if ($current.business -ne 'varejo' -or $current.terminalId) { return }
}
$values = @{}
if ($refreshExisting) {
  $values = @{ role = $current.role; origin = $current.apiOrigin; business = $current.business }
} elseif ($EnableLocal) {
  if ($Selection) { throw 'Forneça somente uma forma de configuração.' }
  if (Test-Path -LiteralPath $configPath) {
    if ($current.role -ne 'cloud') { throw 'Este computador já tem uma configuração de rede local.' }
  }
  $values = @{ role = 'server'; origin = 'http://127.0.0.1:17630'; business = $Business }
} else {
  foreach ($line in Get-Content -LiteralPath $Selection) {
    if ($line -match '^(role|origin|business)=(.*)$') { $values[$Matches[1]] = $Matches[2] }
  }
}
$role = $values['role']
$origin = $values['origin']
if ($role -notin @('cloud', 'server', 'terminal')) { throw 'Modo de instalação inválido.' }

if ($role -eq 'terminal') {
  $address = $null
  if (-not [Uri]::TryCreate($origin, [UriKind]::Absolute, [ref]$address) -or
      $address.Scheme -ne 'https' -or $address.UserInfo -or $address.AbsolutePath -ne '/' -or
      $address.Query -or $address.Fragment) {
    throw 'Informe apenas o endereço HTTPS do servidor local.'
  }
  $origin = $address.GetLeftPart([UriPartial]::Authority)
}

if ($role -eq 'server' -and -not $refreshExisting) {
  $serverSetup = Join-Path $PSScriptRoot 'install-services.ps1'
  if (-not (Test-Path -LiteralPath (Join-Path $Resources 'lanServer/api/index.js') -PathType Leaf)) {
    throw 'Este instalador não contém o pacote homologado dos serviços Movyo LAN.'
  }
  & $serverSetup -Resources $Resources -PreviousResources $PreviousResources
  $ready = Invoke-RestMethod -Uri 'http://127.0.0.1:17630/api/ready' -TimeoutSec 5
  if ($ready.ok -ne $true -or $ready.database -ne 'ready') {
    throw 'Os serviços locais ainda não estão prontos.'
  }
}

$settings = @{ role = $role; apiOrigin = $origin }
if ($role -ne 'cloud' -and $values['business'] -eq 'varejo') {
  $settings.business = 'varejo'
  $settings.terminalId = $current.terminalId
  if (-not $settings.terminalId) { $settings.terminalId = [guid]::NewGuid().ToString() }
}
$config = $settings | ConvertTo-Json -Compress
New-Item -ItemType Directory -Path $ConfigRoot -Force | Out-Null
$temporaryPath = "$configPath.new"
$encoding = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText($temporaryPath, $config, $encoding)
if (Test-Path -LiteralPath $configPath) {
  [IO.File]::Replace($temporaryPath, $configPath, "$configPath.previous")
} else {
  [IO.File]::Move($temporaryPath, $configPath)
}
