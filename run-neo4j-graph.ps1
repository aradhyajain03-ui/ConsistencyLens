# Starts Neo4j if required, loads the ConsistencyLens graph, and prints the
# Browser address. The Cypher file is safe to run repeatedly.

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Write-Host "Starting the Neo4j graph database..." -ForegroundColor Yellow
& docker compose up -d neo4j
if ($LASTEXITCODE -ne 0) { throw "Neo4j could not be started." }

Write-Host "Waiting for Neo4j to become ready..." -ForegroundColor Yellow
$ready = $false
for ($attempt = 1; $attempt -le 30; $attempt++) {
  & docker compose exec -T neo4j cypher-shell -u neo4j -p consistencylens "RETURN 1;" 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) {
    $ready = $true
    break
  }
  Start-Sleep -Seconds 2
}
if (-not $ready) { throw "Neo4j did not become ready. Check 'docker compose logs neo4j'." }

Write-Host "Loading the ConsistencyLens graph..." -ForegroundColor Yellow
& docker compose exec -T neo4j cypher-shell -u neo4j -p consistencylens -f /import/consistencylens-graph.cypher
if ($LASTEXITCODE -ne 0) { throw "The graph import failed." }

Write-Host "`nGraph ready." -ForegroundColor Green
Write-Host "Open http://localhost:7474 in your browser." -ForegroundColor Green
Write-Host "Login: neo4j" -ForegroundColor Green
Write-Host "Password: consistencylens" -ForegroundColor Green
Write-Host "Then paste this query:" -ForegroundColor Green
Write-Host "MATCH graph = (project:Project {name: 'ConsistencyLens'})-[*1..4]->() RETURN graph;" -ForegroundColor Cyan
