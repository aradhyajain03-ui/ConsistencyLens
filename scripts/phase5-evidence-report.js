// Phase 5: create indexes and use an aggregation pipeline to turn the
// durable Shadow Witness records into a concise, presentation-ready report.

const experimentDb = db.getSiblingDB("consistencylens");
const witness = experimentDb.getCollection("shadow_witness");
const writes = experimentDb.getCollection("writes");

// These indexes support the usual audit questions: "show a run" and
// "show the most recent acknowledgements".
witness.createIndex({ runId: 1, acknowledgedAt: -1 }, { name: "run_and_ack_time" });
witness.createIndex({ writeId: 1 }, { name: "write_reference" });
writes.createIndex({ requestedAt: -1 }, { name: "recent_write_time" });

const report = witness.aggregate([
  { $match: { type: "client_write_acknowledgement" } },
  {
    $lookup: {
      from: "writes",
      localField: "writeId",
      foreignField: "_id",
      as: "writtenDocument"
    }
  },
  {
    $set: {
      guarantee: {
        $cond: [
          { $eq: ["$requestedWriteConcern.w", "majority"] },
          "majority replicated before acknowledgement",
          "primary acknowledgement only"
        ]
      },
      sourceDocumentFound: { $gt: [{ $size: "$writtenDocument" }, 0] }
    }
  },
  {
    $project: {
      _id: 0,
      runId: 1,
      label: 1,
      acknowledged: 1,
      latencyMs: 1,
      guarantee: 1,
      sourceDocumentFound: 1,
      acknowledgedAt: 1
    }
  },
  { $sort: { acknowledgedAt: -1 } }
]).toArray();

print("\nShadow Witness aggregation report:");
print("label              | acknowledged | latency (ms) | guarantee");
print("-------------------|--------------|--------------|-----------------------------------------");
for (const row of report) {
  print(`${row.label.padEnd(18)} | ${String(row.acknowledged).padEnd(12)} | ${String(row.latencyMs).padEnd(12)} | ${row.guarantee}`);
}

print(`\nAudit entries analysed: ${report.length}`);
print("MongoDB skills demonstrated: replica sets, write concerns, indexes, $lookup, $set, $project, and $sort.");
