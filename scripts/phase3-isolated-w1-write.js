// Runs inside mongo1 immediately after mongo1 is disconnected from its peers.
// The JSON printed here is saved by the host-side runner as independent witness
// evidence, so it remains available even if this write is rolled back.

const admin = db.getSiblingDB("admin");
const state = admin.hello();

if (!state.isWritablePrimary) {
  throw new Error("mongo1 is not primary. Reconnect it and retry the experiment.");
}

const experimentToken = `partition-w1-${new Date().toISOString()}-${Math.random().toString(16).slice(2)}`;
const requestedAt = new Date();
const write = db.getSiblingDB("consistencylens").getCollection("writes").insertOne({
  experimentToken,
  kind: "isolated-w1",
  requestedAt,
  note: "This write was acknowledged by an isolated primary with w:1."
}, { writeConcern: { w: 1, wtimeout: 5000 } });

print(JSON.stringify({
  event: "isolated_w1_acknowledged",
  experimentToken,
  node: state.me,
  requestedWriteConcern: { w: 1 },
  requestedAt,
  acknowledgedAt: new Date(),
  acknowledged: write.acknowledged
}));
