# Start the local v5 stack for demo.councilgpt.com with every feature on.
#   powershell -File scripts/demo-up.ps1 -Dev      services in docker, app as `next dev` (hot reload)
#   powershell -File scripts/demo-up.ps1           everything in docker, rebuilt
#   powershell -File scripts/demo-up.ps1 -NoBuild  everything in docker, as built
# Then turns on every firm feature (scripts/demo-features.mjs).
param([switch]$Dev, [switch]$NoBuild)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $root

$env:PHONE_PUBLIC_URL = 'https://demo.councilgpt.com'
if ($Dev) {
  # The voice gateway reaches the app on the host for phone calls.
  $env:PHONE_APP_URL = 'http://host.docker.internal:3000'
  docker compose -f docker-compose.v5.yml stop app
  docker compose -f docker-compose.v5.yml up -d minio minio-init pocketbase gotenberg engine voice
} else {
  # The app uses the engine container, so nothing has to run on the host.
  $env:ENGINE_URL = 'http://engine:8787'
  $compose = @('compose', '-f', 'docker-compose.v5.yml', 'up', '-d')
  if (-not $NoBuild) { $compose += '--build' }
  docker @compose
}
if ($LASTEXITCODE -ne 0) { throw 'docker compose up failed' }

for ($i = 0; $i -lt 60; $i++) {
  try { if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://127.0.0.1:8091/api/health).StatusCode -eq 200) { break } } catch {}
  Start-Sleep -Seconds 2
}
node scripts/demo-features.mjs
if ((Get-Service cloudflared).Status -ne 'Running') { Start-Service cloudflared }

if ($Dev) {
  # Same settings the app container gets, pointed at the published ports.
  $env:NEXT_PUBLIC_OS_PB_URL = '/pb'
  $env:OS_PB_URL = 'http://127.0.0.1:8091'
  $env:ENGINE_URL = 'http://127.0.0.1:8787'
  $env:GOTENBERG_URL = 'http://127.0.0.1:3002'
  $env:VOICE_UPSTREAM = 'http://127.0.0.1:8790'
  $env:VOICE_WS_URL = '/voice/ws'
  $env:TRANSCRIBE_PROVIDER = 'gemini'
  $env:VOICE_GCP_PROJECT = 'lisa-councilgpt'
  $env:GOOGLE_APPLICATION_CREDENTIALS = Join-Path $root '.secrets\gcp-lisa-voice.json'
  $env:COUNTRY_CODE = 'US'
  Write-Host 'Starting next dev on :3000 (https://demo.councilgpt.com)'
  npx next dev --turbopack -p 3000
} else {
  Write-Host 'Demo is up at https://demo.councilgpt.com'
}
