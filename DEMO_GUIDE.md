# ConsistencyLens presentation guide

## One-sentence introduction

ConsistencyLens is a controlled CAP-theorem experiment using a three-node
MongoDB replica set. It compares `w:1` and `w:"majority"` writes during a
network partition, then uses Neo4j to visualize the relationships and results.

## Before presenting

Start the MongoDB cluster and Neo4j graph if they are not already running:

```powershell
docker compose up -d
powershell -ExecutionPolicy Bypass -File .\run-neo4j-graph.ps1
```

Open these two windows:

1. PowerShell in the `consistencylens` folder.
2. Neo4j Browser at `http://localhost:7474`.

## Demo flow

### 1. Show the healthy replica set

Run:

```powershell
docker compose exec mongo1 mongosh --quiet /scripts/verify-replication.js
```

Say: “MongoDB is running as a three-node replica set. A majority write reaches
multiple nodes before MongoDB confirms it to the client.”

### 2. Compare write concerns

Run:

```powershell
docker compose exec mongo1 mongosh --quiet /scripts/phase2-write-concern.js
```

Say: “On a healthy cluster, both write concerns succeed. But `w:1` means only
the primary accepted the write, while `w:majority` means a majority replicated
it first.”

### 3. Show the `w:1` partition result

You already collected the evidence in the `evidence` folder. Show the Phase 3
terminal output or rerun it:

```powershell
powershell -ExecutionPolicy Bypass -File .\run-phase3-partition.ps1
```

Say: “The isolated primary acknowledged a `w:1` write. After the other two
nodes elected a new primary and the network healed, that write was absent. It
was never majority durable.”

### 4. Show the `w:majority` partition result

Show the Phase 4 terminal output or rerun it:

```powershell
powershell -ExecutionPolicy Bypass -File .\run-phase4-majority-timeout.ps1
```

Say: “This time the client requested `w:majority`. The isolated node could not
obtain that acknowledgement, so MongoDB did not commit the write across the
replica set. It sacrifices availability to protect consistency.”

### 5. Show MongoDB aggregation skills

Run:

```powershell
docker compose exec mongo1 mongosh --quiet /scripts/phase5-evidence-report.js
```

Say: “The Shadow Witness collection stores acknowledgement evidence. This
report uses indexes and an aggregation pipeline with `$lookup`, `$set`,
`$project`, and `$sort` to connect audit records to source writes.”

### 6. Show the Neo4j dashboard

In Neo4j Browser run:

```cypher
MATCH path = (experiment:Experiment {id: 'phase-3'})-[*0..3]-(related)
RETURN path;
```

Then say: “Neo4j makes the experiment explainable as a graph: the partition,
write concern, outcome, and CAP conclusion are all connected.”

For the complete graph run:

```cypher
MATCH path = ()-[relationship]->()
RETURN path;
```

## Closing conclusion

“ConsistencyLens shows that a MongoDB `w:1` acknowledgement is fast and
available, but not necessarily failover durable. Requiring `w:majority` gives a
stronger consistency guarantee; during a partition, MongoDB may reject the
write rather than claim a guarantee it cannot meet.”

## MongoDB skills demonstrated

- Three-node replica set and election behaviour
- `w:1` and `w:"majority"` write concerns
- Controlled network partition and reconciliation
- Rollback observation and independent evidence files
- Index creation and aggregation pipelines
- `$lookup`, `$set`, `$project`, and `$sort`
- Neo4j relationship visualization of MongoDB experiment results
