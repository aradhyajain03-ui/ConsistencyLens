// Phase 2: establish a safe baseline before any network fault is introduced.
// It records one w:1 write and one w:"majority" write, then stores a durable
// audit entry for each. A later phase will repeat this under a partition.

const databaseName = "consistencylens";
const primaryAddress = db.getSiblingDB("admin").hello().primary;

if (!primaryAddress) {
  throw new Error("No primary is available. Wait a moment and retry.");
}

const primaryClient = new Mongo(`mongodb://${primaryAddress}/?directConnection=true`);
const experimentDb = primaryClient.getDB(databaseName);
const writes = experimentDb.getCollection("writes");
const witness = experimentDb.getCollection("shadow_witness");
// Use a simple portable string so the script works across mongosh versions.
const runId = `${new Date().toISOString()}-${Math.random().toString(16).slice(2)}`;

function performWrite(label, writeConcern) {
  const document = {
    runId,
    label,
    payload: `CAP baseline write: ${label}`,
    requestedAt: new Date()
  };

  const startedAt = Date.now();
  const result = writes.insertOne(document, { writeConcern });
  const acknowledgedAt = new Date();
  const writeLatencyMs = Date.now() - startedAt;

  // The witness entry itself uses majority acknowledgement. It records exactly
  // what configuration the client requested and when MongoDB acknowledged it.
  witness.insertOne({
    runId,
    type: "client_write_acknowledgement",
    writeId: document._id,
    label,
    requestedWriteConcern: writeConcern,
    requestedAt: document.requestedAt,
    acknowledgedAt,
    latencyMs: writeLatencyMs,
    acknowledged: result.acknowledged
  }, { writeConcern: { w: "majority", wtimeout: 10000 } });

  return {
    label,
    writeId: String(document._id),
    concern: JSON.stringify(writeConcern),
    latencyMs: writeLatencyMs,
    acknowledged: result.acknowledged
  };
}

const weak = performWrite("weak-w1", { w: 1, wtimeout: 10000 });
const strong = performWrite("strong-majority", { w: "majority", wtimeout: 10000 });

print(`\nRun ID: ${runId}`);
print(`Primary used: ${primaryAddress}`);
print("\nWrite concern comparison (healthy cluster):");
print("label              | acknowledged | latency (ms) | requested concern");
print("-------------------|--------------|--------------|-------------------");
for (const row of [weak, strong]) {
  print(`${row.label.padEnd(18)} | ${String(row.acknowledged).padEnd(12)} | ${String(row.latencyMs).padEnd(12)} | ${row.concern}`);
}

print("\nInterpretation: both writes survive in a healthy cluster. The important difference is the guarantee:");
print("w:1 means the primary accepted it; w:majority means a majority replicated it before acknowledgement.");
print("The next phase will create a controlled fault to make that distinction observable.");

primaryClient.close();
