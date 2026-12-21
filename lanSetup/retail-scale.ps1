param(
  [switch]$List,
  [ValidatePattern('^COM[1-9]\d{0,2}$')][string]$Port,
  [ValidateSet(1200,2400,4800,9600,19200,38400,57600,115200)][int]$Baud = 9600,
  [ValidateSet('None','Even','Odd')][string]$Parity = 'None',
  [ValidateSet(7,8)][int]$DataBits = 8,
  [switch]$Demand
)
$ErrorActionPreference = 'Stop'
if ($List) {
  [IO.Ports.SerialPort]::GetPortNames()
  return
}
$serial = New-Object IO.Ports.SerialPort($Port, $Baud, [IO.Ports.Parity]$Parity, $DataBits, [IO.Ports.StopBits]::One)
$serial.ReadTimeout = 90
$serial.WriteTimeout = 500
$data = New-Object 'System.Collections.Generic.List[byte]'
try {
  $serial.Open()
  $serial.DiscardInBuffer()
  if ($Demand) { $serial.Write([byte[]]@(5), 0, 1) }
  $timer = [Diagnostics.Stopwatch]::StartNew()
  while ($timer.ElapsedMilliseconds -lt 1700 -and $data.Count -lt 2048) {
    try {
      $byte = $serial.ReadByte()
      if ($byte -ge 0) { $data.Add([byte]$byte) }
      if ($Demand -and $byte -eq 3) { break }
    } catch [TimeoutException] {}
  }
  [Convert]::ToBase64String($data.ToArray())
} finally {
  $serial.Dispose()
}
