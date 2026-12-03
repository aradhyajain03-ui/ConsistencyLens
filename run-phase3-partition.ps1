# Phase 3 runner. It temporarily partitions mongo1 from mongo2/mongo3,
# preserves the acknowledgement as host-side evidence, then heals the cluster.
# It automatically reconnects mongo1 even if a step fails.

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$network = "consistencylens-mongo-cluster"
$isolatedContainer = "consistencylens-mongo1"
$evidenceDirectory = Join-Path $PSScriptRoot "evidence"
New-Item -ItemType Directory -Force -Path $evidenceDirectory | Out-Null

function Require-Success {
  param([string]$Message)
  if ($LASTEXITCODE -ne 0) { throw $Message }
}

# This experiment assumes mongo1 is the initial primary, as configured in
# docker-compose.yml. Do not run it while another experiment is in progress.
$primaryCheck = & docker compose exec -T mongo1 mongosh --quiet /scripts/check-mongo1-primary.js
Require-Success "Could not check mongo1 primary status."
if ($primaryCheck.Trim() -ne "true") {
  throw "mongo1 is not the primary. Run 'docker compose down -v', then 'docker compose up -d' and retry after the replica set initializes."
}

$disconnected = $false
try {
  Write-Host "1/5 Isolating mongo1 from mongo2 and mongo3..." -ForegroundColor Yellow
  & docker network disconnect $network $isolatedContainer
  Require-Success "Could not isolate mongo1."
  $disconnected = $true

  Start-Sleep -Seconds 2
  Write-Host "2/5 Writing to the isolated primary with w:1..." -ForegroundColor Yellow
  $witnessJson = & docker compose exec -T mongo1 mongosh --quiet /scripts/phase3-isolated-w1-write.js
  Require-Success "The isolated w:1 write was not acknowledged."
  $witness = $witnessJson | ConvertFrom-Json
  # Windows filenames cannot contain the ':' characters used in ISO timestamps.
  $safeFileToken = $witness.experimentToken -replace ':', '-'
  $witnessPath = Join-Path $evidenceDirectory ("{0}-isolated-w1.json" -f $safeFileToken)
  $witnessJson | Set-Content -Encoding utf8 $witnessPath
  Write-Host "Independent witness evidence saved to: $witnessPath" -ForegroundColor Green

  Write-Host "3/5 Waiting for mongo2 and mongo3 to elect a new primary..." -ForegroundColor Yellow
  Start-Sleep -Seconds 15
  $tokenArgument = "var experimentToken = '$($witness.experimentToken)';"
  $anchorJson = & docker compose exec -T mongo2 mongosh --quiet --eval $tokenArgument /scripts/phase3-new-primary-anchor.js
  Require-Success "The connected majority did not accept its anchor write."
  $anchorPath = Join-Path $evidenceDirectory ("{0}-majority-anchor.json" -f $safeFileToken)
  $anchorJson | Set-Content -Encoding utf8 $anchorPath

  Write-Host "4/5 Healing the network partition..." -ForegroundColor Yellow
  & docker network connect $network $isolatedContainer
  Require-Success "Could not reconnect mongo1."
  $disconnected = $false

  Write-Host "5/5 Waiting for reconciliation, then checking the final state..." -ForegroundColor Yellow
  Start-Sleep -Seconds 20
  $verificationJson = & docker compose exec -T mongo2 mongosh --quiet --eval $tokenArgument /scripts/phase3-verify-after-heal.js
  Require-Success "Could not verify the final replica-set state."
  $verificationPath = Join-Path $evidenceDirectory ("{0}-post-heal.json" -f $safeFileToken)
  $verificationJson | Set-Content -Encoding utf8 $verificationPath

  Write-Host "`nExperiment complete:" -ForegroundColor Green
  $verificationJson | ConvertFrom-Json | Format-List
  Write-Host "Evidence files are in: $evidenceDirectory" -ForegroundColor Green
}
finally {
  if ($disconnected) {
    Write-Host "Cleaning up: reconnecting mongo1..." -ForegroundColor Yellow
    & docker network connect $network $isolatedContainer 2>$null
  }
}
