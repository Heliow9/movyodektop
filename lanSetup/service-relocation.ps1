function Get-MovyoServiceRelocation {
  param(
    [string]$ImagePath, $Parameters, [string]$Resources, [string]$PreviousResources,
    [string]$State, [string]$ApplicationPath
  )
  $Resources = $Resources.TrimEnd('\')
  $roots = @($Resources)
  if ($PreviousResources) { $roots += $PreviousResources.TrimEnd('\') }
  $installParent = Split-Path -Parent (Split-Path -Parent $Resources)
  $roots += Join-Path $installParent 'Movyo Food\resources'
  $nssm = 'printerInstall\nssm.exe'
  $knownImages = @($roots | ForEach-Object { Join-Path $_ $nssm })
  $knownApplications = @($roots | ForEach-Object { Join-Path $_ $ApplicationPath })
  if ($ImagePath.Trim('"') -notin $knownImages -or $Parameters.Application -notin $knownApplications -or
      $Parameters.AppDirectory -ne $State -or !$Parameters.AppParameters) {
    throw 'O serviço não corresponde à instalação do servidor MV Sistemas.'
  }
  $argsForService = $Parameters.AppParameters
  foreach ($root in $roots) {
    if ($root -eq $Resources) { continue }
    $replacement = [Text.RegularExpressions.MatchEvaluator]{ param($match) "$Resources\" }
    $argsForService = [regex]::Replace($argsForService, [regex]::Escape("$root\"), $replacement, 'IgnoreCase')
  }
  @{
    ImagePath = ('"' + (Join-Path $Resources $nssm) + '"')
    Application = Join-Path $Resources $ApplicationPath
    Arguments = $argsForService
  }
}
