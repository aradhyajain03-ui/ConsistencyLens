// Runs from mongo2 but routes the write to whichever member became primary.
// This establishes a committed history on the healthy two-node majority.

if (typeof experimentToken !== "string" || experimentToken.length === 0) {
  throw new Error("experimentToken was not supplied by the runner.");
}

const cluster = new Mongo("mongodb://mongo2:27017,mongo3:27017/?replicaSet=rs0");
const admin = cluster.getDB("admin");
const state = admin.hello();
const anchor = cluster.getDB("consistencylens").getCollection("writes").insertOne({
  experimentToken,
  kind: "majority-anchor",
  committedAt: new Date(),
  note: "Committed on the connected majority after mongo1 was isolated."
}, { writeConcern: { w: "majority", wtimeout: 10000 } });

print(JSON.stringify({
  event: "majority_anchor_acknowledged",
  experimentToken,
  primary: state.primary,
  acknowledged: anchor.acknowledged,
  acknowledgedAt: new Date()
}));
cluster.close();
