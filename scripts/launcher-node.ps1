function Test-DshNodeVersion([version]$Version) {
  return (($Version.Major -eq 24 -and $Version -ge [version]'24.22.3') -or $Version -ge [version]'26.13.1')
}

function Resolve-DshNode([string]$PortableDir) {
  $system = Get-Command node.exe -ErrorAction SilentlyContinue
  foreach ($candidate in @($system.Source, (Join-Path $PortableDir 'node.exe'))) {
    if (!$candidate -or !(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
    $versionText = $null
    try {
      $prod = [Diagnostics.FileVersionInfo]::GetVersionInfo($candidate).ProductVersion
      if ($prod -match '^(\d+\.\d+\.\d+)') { $versionText = "v$($Matches[1])" }
    } catch { }
    if (-not $versionText) {
      $versionText = & $candidate --version
      if ($LASTEXITCODE -ne 0) { continue }
    }
    if ($versionText -match '^v(\d+\.\d+\.\d+)$' -and (Test-DshNodeVersion $Matches[1])) {
      return $candidate
    }
  }
}
