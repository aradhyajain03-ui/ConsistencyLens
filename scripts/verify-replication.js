// Phase 1 smoke test: insert through the primary and confirm the document
// becomes visible on each replica-set member.

const dbName = "consistencylens";
const collectionName = "phase1_checks";
const primary = db.getSiblingDB("admin").hello().primary;

if (!primary) {
  throw new Error("No primary is available yet. Wait a few seconds and run this again.");
}

const primaryClient = new Mongo(`mongodb://${primary}/?directConnection=true`);
const primaryDb = primaryClient.getDB(dbName);
const marker = {
  _id: new ObjectId(),
  experiment: "phase-1-replication",
  createdAt: new Date(),
  message: "This document should replicate to all three nodes."
};

const writeResult = primaryDb.getCollection(collectionName).insertOne(marker, {
  writeConcern: { w: "majority", wtimeout: 10000 }
});

print(`Primary: ${primary}`);
print(`Inserted marker: ${marker._id}`);
printjson(writeResult);
primaryClient.close();

for (const member of ["mongo1:27017", "mongo2:27017", "mongo3:27017"]) {
  const memberClient = new Mongo(`mongodb://${member}/?directConnection=true`);
  const found = memberClient.getDB(dbName).getCollection(collectionName).findOne({ _id: marker._id });
  print(`${member}: ${found ? "replication verified" : "marker not found yet"}`);
  memberClient.close();
}
