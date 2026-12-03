# ConsistencyLens API Endpoints Reference

## Complete List of 24 API Endpoints

### Original CRUD Endpoints (Functionalities 1-5 related)

#### Notes Management
- `GET /api/notes` - List notes with optional filters (status, category, experimentToken, search)
- `POST /api/notes` - Create a new note with validation
- `PUT /api/notes/:id` - Update an existing note
- `DELETE /api/notes/:id` - Delete a note

#### Statistics
- `GET /api/stats` - Get aggregated note counts by status

---

### Original System Endpoints (Functionalities 1-10 related)

#### Shadow Witness & Change Streams
- `GET /api/shadow-witness-live` - Get recent Shadow Witness events (Functionality 8)

#### Bulk Operations (Transactions)
- `POST /api/notes/bulk-archive` - Archive notes in a transaction (Functionality 9)

#### Neo4j Topology
- `GET /api/topology` - Get cluster topology from Neo4j (Functionality 3)

#### Experiments
- `GET /api/experiments` - List all experiment runs with statistics
- `GET /api/experiments/:token/export` - Export experiment as Markdown (Functionality 4)
- `POST /api/experiments/write-concern-comparison` - Trigger write concern comparison (Functionality 7)

#### Dashboard
- `GET /api/dashboard` - Combined topology and witness data

---

### New User-Defined Endpoints (Functionalities 11-19)

#### Real-time Audit Log
- `GET /api/audit-log?limit=50` - Combined audit and witness feed (Functionality 11)

#### Data Comparison
- `GET /api/compare-experiments?token1=<id>&token2=<id>` - Compare two runs (Functionality 12)

#### Performance Metrics
- `GET /api/performance?hours=24` - Get performance metrics (Functionality 13)

#### Advanced Search
- `GET /api/notes/advanced-search` - Multi-field search with filters (Functionality 14)
  - Query params: title, description, category, status, experimentToken, dateFrom, dateTo

#### Query Performance Analyzer
- `POST /api/query-analyzer` - Analyze query execution plan (Functionality 15)
  - Body: { collection, query, sort }

#### Data Integrity Validator
- `GET /api/data-integrity` - Check data integrity across collections (Functionality 16)

#### Collection Statistics
- `GET /api/collection-stats` - Get detailed collection statistics (Functionality 17)

#### Replication Lag Monitor
- `GET /api/replication-lag` - Monitor replication lag (Functionality 18)

#### Custom Report Generator
- `POST /api/custom-report` - Generate custom reports (Functionality 19)
  - Body: { reportType, filters, groupBy, aggregations }

---

### New NoSQL Endpoints (Functionalities 20-24)

#### Geospatial
- `POST /api/locations` - Add a geospatial location (Functionality 21)
  - Body: { name, lng, lat }
- `GET /api/locations/nearby?lng=<x>&lat=<y>&maxDistance=<m>` - Find nearby locations (Functionality 21)

#### Views
- `GET /api/views/open-findings` - Query open findings view (Functionality 22)

---

## Response Formatting

All endpoints support:
- **Human-readable summary**: Automatic `_summary` field in responses
- **Pretty-printed JSON**: Add `?pretty=true` to any endpoint for formatted output

Example:
```powershell
# Standard response
Invoke-RestMethod -Uri "http://localhost:3000/api/notes"
# Returns: { "_summary": "5 notes retrieved", ... }

# Pretty-printed
Invoke-RestMethod -Uri "http://localhost:3000/api/notes?pretty=true"
# Returns: formatted JSON with indentation
```

---

## Quick Test Commands

### Basic CRUD
```powershell
# Create a note
$body = @{
  title = "Test Note"
  description = "Testing functionality"
  category = "observation"
  status = "open"
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/notes" -Body $body -ContentType "application/json"

# List notes
Invoke-RestMethod -Uri "http://localhost:3000/api/notes"

# Get stats
Invoke-RestMethod -Uri "http://localhost:3000/api/stats"
```

### New Functionalities
```powershell
# Audit log
Invoke-RestMethod -Uri "http://localhost:3000/api/audit-log?limit=20"

# Data integrity
Invoke-RestMethod -Uri "http://localhost:3000/api/data-integrity"

# Collection stats
Invoke-RestMethod -Uri "http://localhost:3000/api/collection-stats"

# Replication lag
Invoke-RestMethod -Uri "http://localhost:3000/api/replication-lag"

# Query analyzer
$body = @{
  collection = "experiment_notes"
  query = @{ status = "open" }
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/query-analyzer" -Body $body -ContentType "application/json"

# Custom report
$body = @{
  groupBy = "category"
  aggregations = @{ count = $true }
} | ConvertTo-Json -Depth 10
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/custom-report" -Body $body -ContentType "application/json"

# Advanced search
Invoke-RestMethod -Uri "http://localhost:3000/api/notes/advanced-search?category=finding&status=open"

# Performance metrics
Invoke-RestMethod -Uri "http://localhost:3000/api/performance?hours=24"

# Geospatial
$body = @{ name = "Test Location"; lng = -73.9857; lat = 40.7484 } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/locations" -Body $body -ContentType "application/json"

# View query
Invoke-RestMethod -Uri "http://localhost:3000/api/views/open-findings"
```

---

## Endpoint Count Verification

Total endpoints: **24** ✅

Breakdown:
- CRUD endpoints: 4 (GET, POST, PUT, DELETE /api/notes)
- System endpoints: 7 (stats, shadow-witness, bulk-archive, topology, experiments, export, write-concern-comparison, dashboard)
- New User-Defined: 9 (audit-log, compare-experiments, performance, advanced-search, query-analyzer, data-integrity, collection-stats, replication-lag, custom-report)
- New NoSQL: 4 (locations POST, locations GET, views)

Note: Some endpoints serve multiple functionalities (e.g., /api/notes serves both CRUD and the Note Validator functionality)

---

## Error Handling

All endpoints return:
- `400` for validation errors with specific error messages
- `404` for not found errors
- `503` when MongoDB is still connecting
- `500` for unexpected server errors

Error response format:
```json
{
  "error": "Specific error message here"
}
```
