# ConsistencyLens

**ConsistencyLens** is a containerized distributed database lab demonstrating the **CAP Theorem** (Consistency, Availability, and Partition Tolerance) using a 3-node **MongoDB** replica set, a **Node.js** full-stack web application, automated network-partition scripts, and a **Neo4j** graph topology explorer.

---

## Architecture & Tech Stack

- **Database Cluster (`rs0`):** 3-node MongoDB 7 replica set (`mongo1`, `mongo2`, `mongo3`) with automatic leader election and oplog replication.
- **Web Application (`localhost:3000`):** Node.js & Express CRUD frontend/backend (`app/`) configured with `w:majority` write concern to record and verify experiment observations in real time.
- **Graph Visualization (`localhost:7474`):** Neo4j 5 Community Edition (`neo4j/`) modeling the replica set topology, write concerns, network partitions, and experimental outcomes.
- **Orchestration & Automation:** Docker Compose (`docker-compose.yml`) paired with PowerShell fault-injection scripts (`run-phase3-partition.ps1`, `run-phase4-majority-timeout.ps1`, `run-neo4j-graph.ps1`) that capture timestamped JSON audit logs in `evidence/`.

---

## Repository Structure

    consistencylens/
    ├── app/                              # Node.js backend & ConsistencyLens Notes web UI
    ├── evidence/                         # Timestamped JSON audit logs from partition experiments
    ├── neo4j/                            # Cypher scripts for modeling cluster topology & outcomes
    ├── scripts/                          # Replica set init, write-concern, and report scripts
    ├── dashboard.html                    # Standalone visual overview dashboard
    ├── docker-compose.yml                # Multi-container cluster definition (MongoDB, Neo4j, App)
    ├── DEMO_GUIDE.md                     # Step-by-step walkthrough guide
    ├── LIVE_DEMO_SCRIPT.md               # Presentation and live demonstration script
    ├── QUICK_DEMO_COMMANDS.txt           # Quick-reference CLI commands
    ├── run-phase3-partition.ps1          # Automates network split + w:1 rollback proof
    ├── run-phase4-majority-timeout.ps1   # Automates network split + w:majority rejection proof
    └── run-neo4j-graph.ps1               # Loads the ConsistencyLens knowledge graph into Neo4j

---

## Quick Start

### 1. Start the Cluster

    docker compose up -d --build
    docker compose ps

### 2. Access the Interfaces

- **ConsistencyLens Notes Web App:** `http://localhost:3000`
- **Neo4j Browser:** `http://localhost:7474` (Username: `neo4j` | Password: `consistencylens`)
- **Static Summary Dashboard:** Open `dashboard.html` directly in any browser.

---

## CAP Theorem Experiments & Scenarios

### Experiment 1: `w:1` Network Partition Rollback (`.\run-phase3-partition.ps1`)
1. Isolates the primary node (`mongo1`) from `mongo2` and `mongo3`.
2. Writes a document to the isolated `mongo1` using write concern `w:1` (local primary acknowledgment only).
3. Waits for `mongo2` and `mongo3` to form a majority quorum and elect a new primary.
4. Heals the network partition and verifies that `mongo1` rolls back the un-replicated `w:1` write to converge with the majority state.

### Experiment 2: `w:majority` Protection During Partition (`.\run-phase4-majority-timeout.ps1`)
1. Isolates `mongo1` from `mongo2` and `mongo3`.
2. Attempts a write on the isolated `mongo1` using `w:majority`.
3. Confirms the write is rejected because `mongo1` cannot reach a 2-node majority, guaranteeing strong consistency (`CP`) with zero un-replicated data.

### Experiment 3: Live Primary Crash & Automatic Failover
1. Stop the primary container (`docker compose stop mongo1`) while saving notes on `http://localhost:3000`.
2. Within ~10 seconds, `mongo2` or `mongo3` wins an automatic election and continues accepting `w:majority` writes without downtime.
3. Restart `mongo1` (`docker compose start mongo1`) and observe it rejoin as a `SECONDARY` and synchronize automatically.

### Experiment 4: Quorum Loss Read-Only Lockdown
1. Stop two nodes simultaneously (`docker compose stop mongo1 mongo2`).
2. The sole surviving node (`mongo3`) steps down to `SECONDARY` because 1 of 3 votes cannot form a majority, blocking writes on `http://localhost:3000` to prevent split-brain divergence.
3. Restart `mongo1` and `mongo2` (`docker compose start mongo1 mongo2`) to restore quorum and resume writes.

---

## Graph Visualization Query

After running `.\run-neo4j-graph.ps1`, open `http://localhost:7474` and execute:

    MATCH graph = (project:Project {name: 'ConsistencyLens'})-[*1..4]->() RETURN graph;

---

## Cleanup

    docker compose down

---

## Authors

- **Aradhya Saraf Jain**
- **Lakshya Agarwal**
