// Re-runnable graph seed for the ConsistencyLens presentation.
// MERGE makes this safe to execute more than once.

MERGE (project:Project {name: "ConsistencyLens"})
SET project.topic = "CAP theorem with MongoDB replica sets";

MERGE (mongo:Technology {name: "MongoDB"})
MERGE (neo:Technology {name: "Neo4j"})
MERGE (project)-[:USES {purpose: "replicated data store"}]->(mongo)
MERGE (project)-[:USES {purpose: "relationship visualization"}]->(neo);

MERGE (replica:ReplicaSet {name: "rs0"})
SET replica.members = 3
MERGE (mongo)-[:HOSTS]->(replica);

MERGE (mongo1:MongoNode {name: "mongo1"})
SET mongo1.initialRole = "primary"
MERGE (mongo2:MongoNode {name: "mongo2"})
SET mongo2.initialRole = "secondary / elected primary"
MERGE (mongo3:MongoNode {name: "mongo3"})
SET mongo3.initialRole = "secondary"
MERGE (replica)-[:CONTAINS]->(mongo1)
MERGE (replica)-[:CONTAINS]->(mongo2)
MERGE (replica)-[:CONTAINS]->(mongo3);

MERGE (p3:Experiment {id: "phase-3", name: "w:1 rollback after partition"})
SET p3.result = "The isolated w:1 document was absent after healing."
MERGE (isolation:Event {id: "phase-3-isolation", label: "Network partition"})
MERGE (weak:WriteConcern {name: "w:1", guarantee: "primary acknowledgement only"})
MERGE (anchor:WriteConcern {name: "w:majority", guarantee: "majority replicated before acknowledgement"})
MERGE (rollback:Outcome {id: "phase-3-result", label: "w:1 rolled back", status: "observed"})
MERGE (project)-[:INCLUDES]->(p3)
MERGE (p3)-[:STARTS_WITH]->(isolation)
MERGE (isolation)-[:ISOLATES]->(mongo1)
MERGE (p3)-[:ATTEMPTS]->(weak)
MERGE (p3)-[:ANCHORS_WITH]->(anchor)
MERGE (p3)-[:RESULTED_IN]->(rollback);

MERGE (p4:Experiment {id: "phase-4", name: "majority write during partition"})
SET p4.result = "The isolated majority write was not acknowledged and was not committed."
MERGE (unavailable:Outcome {id: "phase-4-result", label: "majority acknowledgement unavailable", status: "observed"})
MERGE (project)-[:INCLUDES]->(p4)
MERGE (p4)-[:REQUIRES]->(anchor)
MERGE (p4)-[:RESULTED_IN]->(unavailable);

MERGE (conclusion:Conclusion {name: "Consistency over availability"})
SET conclusion.text = "w:majority refuses acknowledgement during a partition; w:1 may be acknowledged locally but is not failover-durable."
MERGE (p3)-[:SUPPORTS]->(conclusion)
MERGE (p4)-[:SUPPORTS]->(conclusion);

MATCH (node)
RETURN node;
