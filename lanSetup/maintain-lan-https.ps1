param([Parameter(Mandatory)][string]$Node)
$ErrorActionPreference = 'Stop'
$state = Join-Path $env:ProgramData 'MovyoFood/LanServer'
$configFile = Join-Path $state 'config.json'
$pfxFile = Join-Path $state 'lan-server.pfx'
$publicFile = Join-Path $env:ProgramData 'MovyoFood/Movyo-LAN.cer'
$service = 'MovyoLanApi'
$ruleName = 'MovyoLanHttps'
$port = 17633

function Get-StoreAddress($Tls) {
  $profiles = @(Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -in 'Private','DomainAuthenticated' })
  $adapters = @(Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.ifIndex -in $profiles.InterfaceIndex })
  $addresses = @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred |
    Where-Object { $_.InterfaceIndex -in $adapters.ifIndex -and !$_.SkipAsSource -and $_.IPAddress -notmatch '^(127\.|169\.254\.)' })
  $current = $addresses | Where-Object { $_.IPAddress -eq $Tls.address } | Select-Object -First 1
  if ($current) { return $current }
  if ($Tls.interfaceGuid) {
    $adapter = $adapters | Where-Object { [string]$_.InterfaceGuid -eq $Tls.interfaceGuid } | Select-Object -First 1
    if ($adapter) {
      $sameAdapter = @($addresses | Where-Object InterfaceIndex -eq $adapter.ifIndex)
      if ($sameAdapter.Count -eq 1) { return $sameAdapter[0] }
    }
  }
  if ($addresses.Count -eq 1) { return $addresses[0] }
  $defaultRoutes = @(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' |
    Where-Object { $_.InterfaceIndex -in $addresses.InterfaceIndex })
  $routed = @($addresses | Where-Object { $_.InterfaceIndex -in $defaultRoutes.InterfaceIndex })
  if ($routed.Count -eq 1) { return $routed[0] }
}

function Get-StoreAuthority($Leaf, $Tls) {
  if ($Tls.authorityThumbprint) {
    $authority = Get-Item -LiteralPath ('Cert:\LocalMachine\My\' + $Tls.authorityThumbprint)
  } elseif ($Leaf) {
    $chain = [Security.Cryptography.X509Certificates.X509Chain]::new()
    try {
      $chain.ChainPolicy.RevocationMode = 'NoCheck'
      $chain.ChainPolicy.VerificationFlags = 'AllowUnknownCertificateAuthority,IgnoreNotTimeValid'
      Get-ChildItem 'Cert:\LocalMachine\My' | Where-Object Subject -eq $Leaf.Issuer | ForEach-Object {
        [void]$chain.ChainPolicy.ExtraStore.Add($_)
      }
      if (!$chain.Build($Leaf) -or $chain.ChainElements.Count -lt 2) {
        throw 'Nao foi possivel identificar a autoridade do certificado existente.'
      }
      $issuer = $chain.ChainElements[1].Certificate
      $authority = Get-Item -LiteralPath ('Cert:\LocalMachine\My\' + $issuer.Thumbprint)
    } finally { $chain.Dispose() }
  } else {
    $certificateOptions = @{
      Type = 'Custom'; Subject = "CN=Movyo LAN $env:COMPUTERNAME"
      CertStoreLocation = 'Cert:\LocalMachine\My'; KeyAlgorithm = 'RSA'; KeyLength = 3072
      KeyExportPolicy = 'NonExportable'; KeyUsage = @('CertSign','CRLSign')
      TextExtension = @('2.5.29.19={critical}{text}ca=1&pathlength=0')
      NotAfter = (Get-Date).AddYears(5)
    }
    $authority = New-SelfSignedCertificate @certificateOptions
  }
  if (!$authority.HasPrivateKey -or $authority.NotAfter -le (Get-Date).AddDays(10)) {
    throw 'A autoridade do servidor precisa ser renovada.'
  }
  return $authority
}

function Wait-StoreListener([string]$Address) {
  for ($attempt = 0; $attempt -lt 25; $attempt++) {
    try {
      $ready = Invoke-RestMethod -Uri 'http://127.0.0.1:17630/api/ready' -TimeoutSec 2
      if ($ready.database -eq 'ready' -and
          (Get-NetTCPConnection -LocalAddress $Address -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { return }
    } catch {}
    Start-Sleep -Seconds 1
  }
  throw 'A API local nao confirmou o novo endereco HTTPS.'
}

if (!(Test-Path -LiteralPath $configFile) -or (Get-Service $service).Status -ne 'Running') { exit 0 }
try {
  $lock = [IO.File]::Open((Join-Path $state 'database-maintenance.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
} catch [IO.IOException] { exit 0 }
try {
  $config = Get-Content -LiteralPath $configFile -Raw | ConvertFrom-Json
  $target = Get-StoreAddress $config.tls
  if (!$target) { exit 0 }
  $address = $target.IPAddress
  if ($config.tls.address -eq $address -and $config.tls.rotateAfter -and
      [DateTimeOffset]::Parse($config.tls.rotateAfter) -gt [DateTimeOffset]::UtcNow -and
      (Get-NetTCPConnection -LocalAddress $address -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { exit 0 }

  $existingPfx = Test-Path -LiteralPath $pfxFile
  $password = $config.tls.passphrase
  if (!$password) {
    if ($existingPfx) { throw 'O certificado existente nao tem senha na configuracao.' }
    $bytes = New-Object byte[] 32
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($bytes) } finally { $random.Dispose() }
    $password = [Convert]::ToBase64String($bytes)
  }
  $secure = ConvertTo-SecureString $password -AsPlainText -Force
  $leaf = if ($existingPfx) { (Get-PfxData -FilePath $pfxFile -Password $secure -ErrorAction Stop).EndEntityCertificates | Select-Object -First 1 }
  if ($existingPfx -and !$leaf) { throw 'O certificado existente nao pode ser reutilizado.' }
  $authority = Get-StoreAuthority $leaf $config.tls
  $expiry = (Get-Date).AddYears(1)
  if ($expiry -gt $authority.NotAfter.AddDays(-1)) { $expiry = $authority.NotAfter.AddDays(-1) }
  $san = $leaf.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.17' } | Select-Object -First 1
  $sameIp = $san -and $san.Format($false) -match ('(?<![\d.])' + [regex]::Escape($address) + '(?![\d.])')
  $needsCertificate = !$sameIp -or $leaf.NotAfter -le (Get-Date).AddDays(7)
  $suffix = [Guid]::NewGuid().ToString('N')
  $pfxBackup = "$pfxFile.$suffix.bak"
  $configBackup = "$configFile.$suffix.bak"
  $newPfx = "$pfxFile.$suffix.new"
  $newConfig = "$configFile.$suffix.new"
  $rule = Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
  $previousAddresses = if ($rule) { $rule | Get-NetFirewallAddressFilter }
  $createdRule = $false
  $addedPfx = $false
  $safeToClean = $false
  try {
    if ($needsCertificate) {
      $leafOptions = @{
        Type = 'Custom'; Subject = "CN=$address"; CertStoreLocation = 'Cert:\LocalMachine\My'
        Signer = $authority; KeyAlgorithm = 'RSA'; KeyLength = 2048; KeyExportPolicy = 'Exportable'
        KeyUsage = @('DigitalSignature','KeyEncipherment'); NotAfter = $expiry
        TextExtension = @("2.5.29.17={text}IPAddress=$address",'2.5.29.37={text}1.3.6.1.5.5.7.3.1')
      }
      $leaf = New-SelfSignedCertificate @leafOptions
      Export-PfxCertificate -Cert $leaf -FilePath $newPfx -Password $secure | Out-Null
      if ($existingPfx) { [IO.File]::Replace($newPfx, $pfxFile, $pfxBackup) }
      else { [IO.File]::Move($newPfx, $pfxFile); $addedPfx = $true }
    }
    $previousOrigin = 'https://{0}:{1}' -f $config.tls.address, $port
    $origin = 'https://{0}:{1}' -f $address, $port
    $adapter = Get-NetAdapter -InterfaceIndex $target.InterfaceIndex
    $config | Add-Member -NotePropertyName tls -NotePropertyValue @{
      address = $address; passphrase = $password; interfaceGuid = [string]$adapter.InterfaceGuid
      authorityThumbprint = $authority.Thumbprint; rotateAfter = $leaf.NotAfter.ToUniversalTime().AddDays(-7).ToString('o')
    } -Force
    if (!$config.terminalOrigin -or $config.terminalOrigin -eq $previousOrigin) {
      $config | Add-Member -NotePropertyName terminalOrigin -NotePropertyValue $origin -Force
    }
    [IO.File]::WriteAllText($newConfig, ($config | ConvertTo-Json -Depth 20), [Text.UTF8Encoding]::new($false))
    [IO.File]::Replace($newConfig, $configFile, $configBackup)
    if ($rule) {
      $rule | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -LocalAddress $address -RemoteAddress LocalSubnet | Out-Null
    } else {
      New-NetFirewallRule -Name $ruleName -DisplayName 'Movyo HTTPS local' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -Program $Node -LocalAddress $address -RemoteAddress LocalSubnet -Profile Private,Domain | Out-Null
      $createdRule = $true
    }
    Restart-Service $service
    Wait-StoreListener $address
    Export-Certificate -Cert $authority -FilePath $publicFile -Force | Out-Null
    $safeToClean = $true
  } catch {
    if (Test-Path -LiteralPath $pfxBackup) { Copy-Item -LiteralPath $pfxBackup -Destination $pfxFile -Force }
    elseif ($addedPfx) { Remove-Item -LiteralPath $pfxFile -Force }
    if (Test-Path -LiteralPath $configBackup) { Copy-Item -LiteralPath $configBackup -Destination $configFile -Force }
    if ($createdRule) { Remove-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue }
    elseif ($previousAddresses) {
      $rule | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -LocalAddress $previousAddresses.LocalAddress -RemoteAddress $previousAddresses.RemoteAddress -ErrorAction SilentlyContinue | Out-Null
    }
    Restart-Service $service -ErrorAction SilentlyContinue
    $safeToClean = $true
    throw
  } finally {
    foreach ($temporary in @($pfxBackup, $configBackup, $newPfx, $newConfig)) {
      if ($safeToClean -and (Test-Path -LiteralPath $temporary)) { Remove-Item -LiteralPath $temporary -Force }
    }
  }
} catch {
  Add-Content -LiteralPath (Join-Path $state 'https-maintenance.log') -Value ("{0:o} {1}" -f (Get-Date), $_.Exception.Message)
  exit 1
} finally { $lock.Dispose() }
