param(
  [Parameter(Mandatory)][string]$ApiSource,
  [Parameter(Mandatory)][string]$MysqlSource
)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$destination = Join-Path $project 'lanServer'
if (Test-Path -LiteralPath $destination) {
  throw 'Já existe um pacote LAN. Mova o pacote anterior antes de gerar outro.'
}
$api = (Resolve-Path -LiteralPath $ApiSource).Path
$mysql = (Resolve-Path -LiteralPath $MysqlSource).Path
$directories = @('assets','controllers','db','lib','middlewares','models','node_modules','public','routes','services','sockets','sql','utils')
$files = @('index.js','package.json')
foreach ($item in ($directories + $files)) {
  if (-not (Test-Path -LiteralPath (Join-Path $api $item))) { throw "API incompleta: $item" }
}
foreach ($item in @('bin/mysqld.exe','share','lib','LICENSE')) {
  if (-not (Test-Path -LiteralPath (Join-Path $mysql $item))) { throw "MySQL incompleto: $item" }
}
if (Test-Path -LiteralPath (Join-Path $mysql 'data')) { throw 'Selecione uma distribuição MySQL limpa, sem diretório de dados.' }
New-Item -ItemType Directory -Path (Join-Path $destination 'api'), (Join-Path $destination 'mysql') -Force | Out-Null
foreach ($item in ($directories + $files)) {
  Copy-Item -LiteralPath (Join-Path $api $item) -Destination (Join-Path $destination 'api') -Recurse
}
foreach ($item in @('bin','share','lib','LICENSE','README')) {
  Copy-Item -LiteralPath (Join-Path $mysql $item) -Destination (Join-Path $destination 'mysql') -Recurse
}
