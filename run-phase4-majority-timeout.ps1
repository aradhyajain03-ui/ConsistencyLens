# Phase 4 runner. It demonstrates that an isolated primary cannot obtain a
# majority acknowledgement. The finally block always restores connectivity.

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

$primaryCheck = & docker compose exec -T mongo1 mongosh --quiet /scripts/check-mongo1-primary.js
Require-Success "Could not check mongo1 primary status."
if ($primaryCheck.Trim() -ne "true") {
  throw "mongo1 is not the primary. Wait a few seconds and retry. If it remains unavailable, reset the test cluster using the README instructions."
}

$disconnected = $false
try {
  Write-Host "1/5 Isolating mongo1 from mongo2 and mongo3..." -ForegroundColor Yellow
  & docker network disconnect $network $isolatedContainer
  Require-Success "Could not isolate mongo1."
  $disconnected = $true

  Start-Sleep -Seconds 2
  Write-Host "2/5 Attempting a majority write from the isolated primary (about 7 seconds)..." -ForegroundColor Yellow
  $attemptJson = & docker compose exec -T mongo1 mongosh --quiet /scripts/phase4-isolated-majority-write.js
  Require-Success "Could not run the isolated majority-write attempt."
  $attempt = $attemptJson | ConvertFrom-Json
  $safeFileToken = $attempt.experimentToken -replace ':', '-'
  $attemptPath = Join-Path $evidenceDirectory ("{0}-isolated-majority-attempt.json" -f $safeFileToken)
  $attemptJson | Set-Content -Encoding utf8 $attemptPath
  Write-Host "Independent attempt evidence saved to: $attemptPath" -ForegroundColor Green

  Write-Host "3/5 Waiting for mongo2 and mongo3 to elect a new primary..." -ForegroundColor Yellow
  Start-Sleep -Seconds 15

  Write-Host "4/5 Healing the network partition..." -ForegroundColor Yellow
  & docker network connect $network $isolatedContainer
  Require-Success "Could not reconnect mongo1."
  $disconnected = $false

  Write-Host "5/5 Waiting for reconciliation, then checking the final state..." -ForegroundColor Yellow
  Start-Sleep -Seconds 20
  $tokenArgument = "var experimentToken = '$($attempt.experimentToken)';"
  $verificationJson = & docker compose exec -T mongo2 mongosh --quiet --eval $tokenArgument /scripts/phase4-verify-after-heal.js
  Require-Success "Could not verify the final replica-set state."
  $verificationPath = Join-Path $evidenceDirectory ("{0}-post-heal.json" -f $safeFileToken)
  $verificationJson | Set-Content -Encoding utf8 $verificationPath

  Write-Host "`nExperiment complete:" -ForegroundColor Green
  $attempt | Format-List
  $verificationJson | ConvertFrom-Json | Format-List
  Write-Host "Evidence files are in: $evidenceDirectory" -ForegroundColor Green
}
finally {
  if ($disconnected) {
    Write-Host "Cleaning up: reconnecting mongo1..." -ForegroundColor Yellow
    & docker network connect $network $isolatedContainer 2>$null
  }
}
