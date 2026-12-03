// Live topology sync: probes each MongoDB node with a DIRECT connection
// (bypassing the replica-set driver's automatic routing/failover) so that
// a network partition is actually visible, then writes the observed
// up/unreachable status into Neo4j as node and relationship properties.
//
// Run once:    node sync-topology.js
// Run on loop: node sync-topology.js --watch   (every 3s, Ctrl+C to stop)
//
// Use this DURING run-phase3-partition.ps1 or run-phase4-majority-timeout.ps1
// (in a second terminal) to watch the Neo4j graph update live as mongo1 is
// isolated and reconnected.

import { MongoClient } from "mongodb";
import neo4j from "neo4j-driver";

const NODES = ["mongo1", "mongo2", "mongo3"];
const NEO4J_URI = process.env.NEO4J_URI || "bolt://neo4j:7687";
const NEO4J_USER = process.env.NEO4J_USER || "neo4j";
const NEO4J_PASSWORD = process.env.NEO4J_PASSWORD || "consistencylens";

async function probeNode(name) {
  const uri = `mongodb://${name}:27017/?directConnection=true&serverSelectionTimeoutMS=2000`;
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const hello = await client.db("admin").command({ hello: 1 });
    return {
      name,
      reachable: true,
      isWritablePrimary: Boolean(hello.isWritablePrimary),
      setName: hello.setName || null
    };
  } catch (error) {
    return { name, reachable: false, error: error.message };
  } finally {
    await client.close().catch(() => {});
  }
}

async function syncToNeo4j(results) {
  const driver = neo4j.driver(NEO4J_URI, neo4j.auth.basic(NEO4J_USER, NEO4J_PASSWORD));
  const session = driver.session();
  try {
    for (const node of results) {
      await session.run(
        `MERGE (n:MongoNode {name: $name})
         SET n.status = $status,
             n.isWritablePrimary = $isWritablePrimary,
             n.lastSyncedAt = datetime()`,
        {
          name: node.name,
          status: node.reachable ? "up" : "unreachable",
          isWritablePrimary: Boolean(node.isWritablePrimary)
        }
      );
    }

    // The demo always isolates mongo1, so its link to each peer is the one
    // that actually flips between "connected" and "partitioned".
    const mongo1 = results.find(r => r.name === "mongo1");
    for (const peerName of ["mongo2", "mongo3"]) {
      const peer = results.find(r => r.name === peerName);
      const linkStatus = mongo1.reachable && peer.reachable ? "connected" : "partitioned";
      await session.run(
        `MATCH (a:MongoNode {name: "mongo1"}), (b:MongoNode {name: $peerName})
         MERGE (a)-[r:LINKED_TO]-(b)
         SET r.status = $linkStatus, r.checkedAt = datetime()`,
        { peerName, linkStatus }
      );
    }
  } finally {
    await session.close();
    await driver.close();
  }
}

async function runOnce() {
  const results = await Promise.all(NODES.map(probeNode));
  const summary = results
    .map(r => `${r.name}: ${r.reachable ? "UP" : "UNREACHABLE"}${r.isWritablePrimary ? " (primary)" : ""}`)
    .join(" | ");
  console.log(`[${new Date().toISOString()}] ${summary}`);
  await syncToNeo4j(results);
}

const watchMode = process.argv.includes("--watch");
if (watchMode) {
  console.log("Watching live cluster topology every 3s. Press Ctrl+C to stop.");
  runOnce().catch(err => console.error(err.message));
  setInterval(() => {
    runOnce().catch(err => console.error(err.message));
  }, 3000);
} else {
  runOnce()
    .then(() => process.exit(0))
    .catch(err => {
      console.error(err.message);
      process.exit(1);
    });
}
