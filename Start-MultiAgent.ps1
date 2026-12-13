param(
    [int]$Port = 3080,
    [switch]$NoOpen
)
$ErrorActionPreference = 'Stop'

# Google Vertex AI (Gemini 4 Argon) con Application Default Credentials.
# Pon acá el id de tu proyecto de Google Cloud (o define GOOGLE_CLOUD_PROJECT antes de arrancar).
if (-not $env:GOOGLE_CLOUD_PROJECT) { $env:GOOGLE_CLOUD_PROJECT = '' }
# En Windows, gcloud guarda ADC en %APPDATA%\gcloud. El adaptador de DSH busca por defecto
# la ruta de Linux (~/.config/gcloud), así que se indica la ruta real de forma explícita.
# Solo se configura Vertex si hay un proyecto o credenciales: quien no usa Google no ve avisos.
$adcFile = Join-Path $env:APPDATA 'gcloud\application_default_credentials.json'
$adcExiste = Test-Path -LiteralPath $adcFile
if ($adcExiste -or -not [string]::IsNullOrWhiteSpace($env:GOOGLE_CLOUD_PROJECT)) {
    $env:GOOGLE_CLOUD_LOCATION = 'global'
    $env:VERTEX_LOCATION = 'global'
    if ($adcExiste) {
        $env:GOOGLE_APPLICATION_CREDENTIALS = $adcFile
    } else {
        Write-Warning "No se encontró ADC en $adcFile. Ejecuta 'gcloud auth application-default login'. Vertex no funcionará hasta entonces."
    }
}

$taskProfileDir = $PSScriptRoot
Push-Location -LiteralPath $taskProfileDir
try {
    $taskProfileName = Split-Path -Leaf $taskProfileDir
    $taskLaunchArgs = @('--profile', $taskProfileName, '--port', "$Port")
    if ($NoOpen) { $taskLaunchArgs += '--no-open' }
    $taskLocalHost = Join-Path $taskProfileDir 'node_modules\@deepseek-ai\dsh\lib\bin.js'
    if (Test-Path -LiteralPath $taskLocalHost) { & node $taskLocalHost @taskLaunchArgs }
    else { & dsh @taskLaunchArgs }
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
