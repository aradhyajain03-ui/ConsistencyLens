// The host runner supplies experimentToken via --eval.
if (typeof experimentToken === "undefined") {
  throw new Error("experimentToken was not supplied by the runner.");
}

const cluster = new Mongo("mongodb://mongo1:27017,mongo2:27017,mongo3:27017/?replicaSet=rs0");
const writes = cluster.getDB("consistencylens").getCollection("writes");
const documentPresentAfterHeal = writes.countDocuments({
  experimentToken,
  kind: "isolated-majority"
}) > 0;

print(JSON.stringify({
  event: "post_heal_majority_write_verification",
  experimentToken,
  checkedAt: new Date(),
  documentPresentAfterHeal,
  interpretation: documentPresentAfterHeal
    ? "The document remains, so inspect this run before presenting it as a timeout demonstration."
    : "The majority write was not committed across the replica set."
}));
