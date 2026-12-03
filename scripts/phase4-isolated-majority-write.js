// Runs on mongo1 while it cannot reach the other two replica-set members.
// A majority acknowledgement cannot be obtained from one isolated member.

const admin = db.getSiblingDB("admin");
const state = admin.hello();

if (!state.isWritablePrimary) {
  throw new Error("mongo1 is not primary. Reconnect it and retry the experiment.");
}

const experimentToken = `partition-majority-${new Date().toISOString()}-${Math.random().toString(16).slice(2)}`;
const requestedAt = new Date();
let outcome;

try {
  const write = db.getSiblingDB("consistencylens").getCollection("writes").insertOne({
    experimentToken,
    kind: "isolated-majority",
    requestedAt,
    note: "This majority write was attempted while the primary was isolated."
  }, { writeConcern: { w: "majority", wtimeout: 7000 } });

  outcome = {
    acknowledged: write.acknowledged,
    unexpectedlySucceeded: true
  };
} catch (error) {
  // A write-concern timeout is the expected consistency-first result here.
  outcome = {
    acknowledged: false,
    unexpectedlySucceeded: false,
    errorName: error.name,
    errorCode: error.code,
    errorMessage: error.message
  };
}

print(JSON.stringify({
  event: "isolated_majority_write_attempt",
  experimentToken,
  node: state.me,
  requestedWriteConcern: { w: "majority", wtimeout: 7000 },
  requestedAt,
  completedAt: new Date(),
  outcome,
  interpretation: outcome.unexpectedlySucceeded
    ? "Unexpected: inspect the replica-set state before relying on this result."
    : "Expected: the isolated primary could not obtain a majority acknowledgement."
}));
