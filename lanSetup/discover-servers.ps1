param([Parameter(Mandatory)][string]$Output)
$ErrorActionPreference = 'Stop'
$nonce = [Guid]::NewGuid().ToString('N')
$utf8 = [Text.Encoding]::ASCII
$listener = [Net.Sockets.UdpClient]::new(0)
$results = @{}
try {
  $listener.EnableBroadcast = $true
  $data = $utf8.GetBytes("MOVYO_DISCOVER_V1 $nonce")
  $destinations = @('255.255.255.255')
  foreach ($nic in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($nic.OperationalStatus -ne 'Up') { continue }
    foreach ($link in $nic.GetIPProperties().UnicastAddresses) {
      if ($link.Address.AddressFamily -ne 'InterNetwork' -or [Net.IPAddress]::IsLoopback($link.Address)) { continue }
      $bytes = $link.Address.GetAddressBytes()
      $mask = $link.IPv4Mask.GetAddressBytes()
      if ($mask[3] -ge 254) { continue }
      for ($i = 0; $i -lt 4; $i++) { $bytes[$i] = $bytes[$i] -bor (255 -bxor $mask[$i]) }
      $destinations += [Net.IPAddress]::new($bytes).ToString()
    }
  }
  foreach ($address in ($destinations | Select-Object -Unique)) {
    try { $null = $listener.Send($data, $data.Length, $address, 17634) } catch {}
  }
  $timer = [Diagnostics.Stopwatch]::StartNew()
  $listener.Client.ReceiveTimeout = 180
  $remote = [Net.IPEndPoint]::new([Net.IPAddress]::Any, 0)
  while ($timer.ElapsedMilliseconds -lt 1800 -and $results.Count -lt 20) {
    try { $message = $utf8.GetString($listener.Receive([ref]$remote)) }
    catch [Net.Sockets.SocketException] { continue }
    if ($remote.Port -eq 17634 -and $message -cmatch "^MOVYO_SERVER_V1 $nonce ([A-Za-z0-9._-]{1,63})$") {
      $results[$remote.Address.ToString()] = $Matches[1]
    }
  }
} finally { $listener.Dispose() }
$lines = @('[servers]')
$index = 0
foreach ($address in ($results.Keys | Sort-Object)) {
  $lines += "name$index=$($results[$address]) ($address)"
  $lines += "origin$index=https://${address}:17633"
  $index++
}
$lines += "count=$index"
[IO.File]::WriteAllLines($Output, $lines, $utf8)
