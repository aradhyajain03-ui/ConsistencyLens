// Checks final committed state through the healthy replica set after healing.

if (typeof experimentToken !== "string" || experimentToken.length === 0) {
  throw new Error("experimentToken was not supplied by the runner.");
}

const cluster = new Mongo("mongodb://mongo1:27017,mongo2:27017,mongo3:27017/?replicaSet=rs0");
const writes = cluster.getDB("consistencylens").getCollection("writes");
const isolatedWrite = writes.findOne({ experimentToken, kind: "isolated-w1" });
const anchorWrite = writes.findOne({ experimentToken, kind: "majority-anchor" });

print(JSON.stringify({
  event: "post_heal_verification",
  experimentToken,
  isolatedW1WritePresent: Boolean(isolatedWrite),
  majorityAnchorPresent: Boolean(anchorWrite),
  checkedAt: new Date(),
  interpretation: isolatedWrite
    ? "The isolated w:1 write is still visible; inspect replication status before drawing a conclusion."
    : "The isolated w:1 write is absent after healing, while the majority anchor remains."
}));
cluster.close();
