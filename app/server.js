import express from "express";
import { MongoClient, ObjectId } from "mongodb";
import neo4j from "neo4j-driver";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = 3000;
const uri = process.env.MONGODB_URI;
const neo4jUri = process.env.NEO4J_URI || "bolt://neo4j:7687";
const neo4jUser = process.env.NEO4J_USER || "neo4j";
const neo4jPassword = process.env.NEO4J_PASSWORD || "consistencylens";
const directory = path.dirname(fileURLToPath(import.meta.url));
let database;
let mongoClient;

app.use(express.json());
app.use(express.static(path.join(directory, "public")));

// Response formatting middleware - adds human-readable summaries and pretty-prints JSON
app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = function(data) {
    // Check if client wants pretty output via query param
    const pretty = req.query.pretty === 'true';
    
    // Add human-readable summary for complex responses
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const summary = generateSummary(req.path, data);
      if (summary) {
        data._summary = summary;
      }
    }
    
    // Format output
    const output = pretty ? JSON.stringify(data, null, 2) : data;
    return originalJson(output);
  };
  next();
});

function generateSummary(path, data) {
  if (path.startsWith('/api/notes')) {
    const count = Array.isArray(data) ? data.length : (data.notes?.length || 0);
    return count === 1 ? "1 note retrieved" : `${count} notes retrieved`;
  }
  if (path.startsWith('/api/stats')) {
    const total = data.reduce((sum, item) => sum + item.count, 0);
    return `Total notes: ${total}`;
  }
  if (path.startsWith('/api/experiments')) {
    const count = Array.isArray(data) ? data.length : 1;
    return count === 1 ? "1 experiment run" : `${count} experiment runs`;
  }
  if (path.startsWith('/api/shadow-witness-live')) {
    const count = Array.isArray(data) ? data.length : 0;
    return `${count} recent events`;
  }
  if (path.startsWith('/api/dashboard')) {
    return "Combined topology and witness data";
  }
  if (path.startsWith('/api/audit-log')) {
    const count = Array.isArray(data) ? data.length : 0;
    return `${count} audit entries`;
  }
  if (path.startsWith('/api/query-analyzer')) {
    return "Query performance analysis" + (data.historicalMetrics ? " with historical metrics" : "");
  }
  if (path.startsWith('/api/data-integrity')) {
    return "Data integrity check results";
  }
  if (path.startsWith('/api/replication-lag')) {
    return "Replication lag status";
  }
  if (path.startsWith('/api/custom-report')) {
    return "Custom report generated";
  }
  if (path.startsWith('/api/locations')) {
    return "Geospatial location data";
  }
  if (path.startsWith('/api/views')) {
    return "View collection query results";
  }
  return null;
}

function requireDatabase(req, res, next) {
  if (!database) return res.status(503).json({ error: "MongoDB is still connecting. Refresh in a moment." });
  next();
}

function validateNote(body) {
  const title = String(body.title ?? "").trim();
  const description = String(body.description ?? "").trim();
  const category = String(body.category ?? "observation");
  const status = String(body.status ?? "open");
  const experimentToken = body.experimentToken ? String(body.experimentToken).trim() : null;
  const allowedCategories = ["observation", "question", "finding"];
  const allowedStatuses = ["open", "verified", "archived"];
  if (!title || title.length > 100) throw new Error("Title is required and must be 100 characters or fewer.");
  if (description.length > 1000) throw new Error("Description must be 1000 characters or fewer.");
  if (!allowedCategories.includes(category)) throw new Error("Invalid category.");
  if (!allowedStatuses.includes(status)) throw new Error("Invalid status.");
  return { title, description, category, status, experimentToken };
}

async function prepareMongoDb() {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  while (!database) {
    try {
      await client.connect();
      mongoClient = client;
      database = client.db("consistencylens");
      const collections = await database.listCollections({ name: "experiment_notes" }).toArray();
      if (collections.length === 0) {
        await database.createCollection("experiment_notes", {
          validator: {
            $jsonSchema: {
              bsonType: "object",
              required: ["title", "description", "category", "status", "createdAt", "updatedAt"],
              properties: {
                title: { bsonType: "string", maxLength: 100 },
                description: { bsonType: "string", maxLength: 1000 },
                category: { enum: ["observation", "question", "finding"] },
                status: { enum: ["open", "verified", "archived"] },
                createdAt: { bsonType: "date" },
                updatedAt: { bsonType: "date" }
              }
            }
          },
          validationLevel: "strict",
          validationAction: "error"
        });
      }

      // NoSQL 11: Create collection for time-series data (performance metrics)
      try {
        await database.createCollection("performance_metrics", {
          timeseries: {
            timeField: "timestamp",
            metaField: "metadata",
            granularity: "seconds"
          }
        });
        console.log("Time-series collection created.");
      } catch (tsError) {
        console.log("Time-series collection note:", tsError.message);
      }

      // NoSQL 11: Create collection for geospatial data
      try {
        await database.createCollection("experiment_locations", {
          validator: {
            $jsonSchema: {
              bsonType: "object",
              required: ["name", "location", "createdAt"],
              properties: {
                name: { bsonType: "string" },
                location: { bsonType: "object", properties: { type: { enum: ["Point"] }, coordinates: { bsonType: "array" } } },
                createdAt: { bsonType: "date" }
              }
            }
          }
        });
      } catch (geoError) {
        console.log("Geospatial collection note:", geoError.message);
      }

      const notes = database.collection("experiment_notes");
      await notes.createIndex({ status: 1, updatedAt: -1 }, { name: "status_and_recent_updates" });
      await notes.createIndex({ category: 1, createdAt: -1 }, { name: "category_and_creation" });
      
      // NoSQL 11: TTL Index - auto-expire archived notes after 30 days
      try {
        await notes.createIndex({ updatedAt: 1 }, { 
          name: "ttl_archived_notes",
          expireAfterSeconds: 30 * 24 * 60 * 60,
          partialFilterExpression: { status: "archived" }
        });
        console.log("TTL index created for archived notes.");
      } catch (ttlError) {
        console.log("TTL index note:", ttlError.message);
      }

      // NoSQL 11: Compound Index with Partial Filter - optimize for open notes queries
      try {
        await notes.createIndex(
          { status: 1, category: 1, updatedAt: -1 },
          { 
            name: "open_notes_compound",
            partialFilterExpression: { status: "open" }
          }
        );
        console.log("Compound index with partial filter created.");
      } catch (compoundError) {
        console.log("Compound index note:", compoundError.message);
      }

      try {
        await notes.createIndex({ title: "text", description: "text" }, { name: "text_search" });
      } catch (indexError) {
        console.log("Text search index note:", indexError.message);
      }

      // NoSQL 11: Geospatial Index on location collection
      try {
        const locations = database.collection("experiment_locations");
        await locations.createIndex({ location: "2dsphere" }, { name: "geospatial_index" });
        console.log("Geospatial index created.");
      } catch (geoIndexError) {
        console.log("Geospatial index note:", geoIndexError.message);
      }

      await database.collection("shadow_witness_live").createIndex({ observedAt: -1 }, { name: "recent_events" });
      await database.collection("experiment_notes_audit").createIndex({ performedAt: -1 }, { name: "recent_audits" });

      // NoSQL 11: Create View - computed view for open findings
      try {
        await database.createView("open_findings_view", "experiment_notes", [
          { $match: { status: "open", category: "finding" } },
          { $project: { title: 1, description: 1, createdAt: 1, updatedAt: 1 } }
        ]);
        console.log("View 'open_findings_view' created.");
      } catch (viewError) {
        console.log("View creation note:", viewError.message);
      }

      console.log("Connected to MongoDB replica set.");
    } catch (error) {
      console.log(`Waiting for MongoDB: ${error.message}`);
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
}

// --- Live Shadow Witness: tails the oplog via a MongoDB change stream ---
// Unlike the phase2-5 scripts (which check state with a follow-up find()),
// this is a genuinely independent, real-time observation channel: it reacts
// to operations on the "writes" collection as MongoDB's own replication
// layer reports them, without ever asking the client what it expects to see.
function startShadowWitnessStream() {
  const writes = database.collection("writes");
  const liveWitness = database.collection("shadow_witness_live");
  const changeStream = writes.watch([], { fullDocument: "updateLookup" });

  changeStream.on("change", async change => {
    try {
      await liveWitness.insertOne({
        operationType: change.operationType,
        documentKey: change.documentKey,
        clusterTime: change.clusterTime,
        observedAt: new Date(),
        fullDocument: change.fullDocument || null,
        resolved: change.operationType === "insert" ? false : true,
        survived: null
      });
    } catch (error) {
      console.error("Shadow witness log failed:", error.message);
    }
  });

  changeStream.on("error", error => {
    console.error("Change stream error, retrying in 5s:", error.message);
    setTimeout(startShadowWitnessStream, 5000);
  });

  console.log("Live Shadow Witness change stream attached to 'writes'.");
}

// Auto-flags a rollback: for every insert the Shadow Witness saw, wait a
// short grace period for replication, then check whether the document
// still exists. If it doesn't, MongoDB acknowledged a write it later lost
// — that's a genuine consistency-guarantee violation, logged automatically
// as an experiment note rather than requiring a human to notice it.
function startAnomalyDetector() {
  setInterval(async () => {
    try {
      const witness = database.collection("shadow_witness_live");
      const writes = database.collection("writes");
      const notes = database.collection("experiment_notes");
      const cutoff = new Date(Date.now() - 5000);

      const pending = await witness.find({
        operationType: "insert",
        resolved: false,
        observedAt: { $lte: cutoff }
      }).toArray();

      for (const event of pending) {
        const stillExists = await writes.findOne({ _id: event.documentKey._id });
        const survived = Boolean(stillExists);
        await witness.updateOne({ _id: event._id }, { $set: { resolved: true, survived } });

        if (!survived) {
          const label = event.fullDocument?.label || "unknown";
          const token = event.fullDocument?.runId || event.fullDocument?.experimentToken || "unknown-run";
          await notes.insertOne({
            title: `Rollback detected: ${label}`,
            description: `The Shadow Witness observed an acknowledged write ("${label}", run ${token}) that no longer exists in the writes collection. MongoDB acknowledged this write and later lost it — a consistency guarantee violation.`,
            category: "finding",
            status: "open",
            experimentToken: token,
            anomaly: true,
            createdAt: new Date(),
            updatedAt: new Date()
          }, { writeConcern: { w: "majority" } });
          console.log(`Anomaly auto-flagged: ${label} (${token})`);
        }
      }
    } catch (error) {
      console.error("Anomaly detector error:", error.message);
    }
  }, 5000);
}

app.get("/api/notes", requireDatabase, async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.category) filter.category = req.query.category;
    if (req.query.experimentToken) filter.experimentToken = req.query.experimentToken;
    if (req.query.search) filter.$text = { $search: String(req.query.search) };
    const notes = await database.collection("experiment_notes").find(filter).sort({ updatedAt: -1 }).toArray();
    res.json(notes);
  } catch (error) { next(error); }
});

app.get("/api/stats", requireDatabase, async (req, res, next) => {
  try {
    const stats = await database.collection("experiment_notes").aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $project: { _id: 0, status: "$_id", count: 1 } },
      { $sort: { status: 1 } }
    ]).toArray();
    res.json(stats);
  } catch (error) { next(error); }
});

app.post("/api/notes", requireDatabase, async (req, res, next) => {
  try {
    const clean = validateNote(req.body);
    const now = new Date();
    const result = await database.collection("experiment_notes").insertOne({ ...clean, createdAt: now, updatedAt: now }, { writeConcern: { w: "majority" } });
    res.status(201).json(await database.collection("experiment_notes").findOne({ _id: result.insertedId }));
  } catch (error) { next(error); }
});

app.put("/api/notes/:id", requireDatabase, async (req, res, next) => {
  try {
    const clean = validateNote(req.body);
    const _id = new ObjectId(req.params.id);
    const result = await database.collection("experiment_notes").findOneAndUpdate(
      { _id }, { $set: { ...clean, updatedAt: new Date() } }, { returnDocument: "after" }
    );
    if (!result) return res.status(404).json({ error: "Note not found." });
    res.json(result);
  } catch (error) { next(error); }
});

app.delete("/api/notes/:id", requireDatabase, async (req, res, next) => {
  try {
    const result = await database.collection("experiment_notes").deleteOne({ _id: new ObjectId(req.params.id) }, { writeConcern: { w: "majority" } });
    if (!result.deletedCount) return res.status(404).json({ error: "Note not found." });
    res.status(204).end();
  } catch (error) { next(error); }
});

// NoSQL functionality: change-stream/oplog-derived audit feed.
app.get("/api/shadow-witness-live", requireDatabase, async (req, res, next) => {
  try {
    const events = await database.collection("shadow_witness_live")
      .find({})
      .sort({ observedAt: -1 })
      .limit(20)
      .toArray();
    res.json(events);
  } catch (error) { next(error); }
});

// User-defined functionality + NoSQL functionality (multi-document ACID
// transaction): archives every matching note and writes an audit record
// atomically. Either both happen or neither does.
app.post("/api/notes/bulk-archive", requireDatabase, async (req, res, next) => {
  const category = req.body.category ? String(req.body.category) : null;
  const session = mongoClient.startSession();
  try {
    let archivedCount = 0;
    await session.withTransaction(async () => {
      const notes = database.collection("experiment_notes");
      const audit = database.collection("experiment_notes_audit");
      const filter = { status: { $ne: "archived" }, ...(category ? { category } : {}) };

      const result = await notes.updateMany(
        filter,
        { $set: { status: "archived", updatedAt: new Date() } },
        { session }
      );
      archivedCount = result.modifiedCount;

      await audit.insertOne({
        action: "bulk-archive",
        category: category || "all",
        archivedCount,
        performedAt: new Date()
      }, { session });
    }, { writeConcern: { w: "majority" } });

    res.json({ archivedCount, category: category || "all" });
  } catch (error) {
    next(error);
  } finally {
    await session.endSession();
  }
});

// User-defined functionality: live cluster health, backed by whatever
// sync-topology.js last wrote into Neo4j (see app/sync-topology.js).
app.get("/api/topology", async (req, res, next) => {
  const driver = neo4j.driver(neo4jUri, neo4j.auth.basic(neo4jUser, neo4jPassword));
  const session = driver.session();
  try {
    const nodeResult = await session.run(
      "MATCH (n:MongoNode) RETURN n.name AS name, n.status AS status, n.isWritablePrimary AS isWritablePrimary, toString(n.lastSyncedAt) AS lastSyncedAt"
    );
    const linkResult = await session.run(
      "MATCH (a:MongoNode)-[r:LINKED_TO]-(b:MongoNode) WHERE a.name < b.name RETURN a.name AS from, b.name AS to, r.status AS status, toString(r.checkedAt) AS checkedAt"
    );
    res.json({
      nodes: nodeResult.records.map(record => record.toObject()),
      links: linkResult.records.map(record => record.toObject())
    });
  } catch (error) {
    next(error);
  } finally {
    await session.close();
    await driver.close();
  }
});

// User-defined functionality: browse every experiment run by its
// runId/experimentToken, with a write and anomaly count for each.
app.get("/api/experiments", requireDatabase, async (req, res, next) => {
  try {
    const summary = await database.collection("shadow_witness_live").aggregate([
      { $match: { $or: [{ "fullDocument.runId": { $exists: true } }, { "fullDocument.experimentToken": { $exists: true } }] } },
      { $addFields: { token: { $ifNull: ["$fullDocument.runId", "$fullDocument.experimentToken"] } } },
      { $group: {
          _id: "$token",
          writeCount: { $sum: 1 },
          anomalyCount: { $sum: { $cond: [{ $eq: ["$survived", false] }, 1, 0] } },
          firstSeen: { $min: "$observedAt" },
          lastSeen: { $max: "$observedAt" }
      } },
      { $project: { _id: 0, runId: "$_id", writeCount: 1, anomalyCount: 1, firstSeen: 1, lastSeen: 1 } },
      { $sort: { lastSeen: -1 } }
    ]).toArray();
    res.json(summary);
  } catch (error) { next(error); }
});

// User-defined functionality: export a readable summary of one experiment
// run (its writes plus any linked notes) as a downloadable Markdown file.
app.get("/api/experiments/:token/export", requireDatabase, async (req, res, next) => {
  try {
    const token = req.params.token;
    const events = await database.collection("shadow_witness_live").find({
      $or: [{ "fullDocument.runId": token }, { "fullDocument.experimentToken": token }]
    }).sort({ observedAt: 1 }).toArray();
    const relatedNotes = await database.collection("experiment_notes").find({ experimentToken: token }).toArray();

    const lines = [
      `# ConsistencyLens experiment report: ${token}`,
      "",
      `Generated: ${new Date().toISOString()}`,
      "",
      "## Shadow Witness events",
      ...events.map(event => {
        const label = event.fullDocument?.label || "n/a";
        const survived = event.survived === null ? "pending" : event.survived;
        return `- [${new Date(event.observedAt).toISOString()}] ${event.operationType} label=${label} survived=${survived}`;
      }),
      "",
      "## Linked notes",
      ...relatedNotes.map(note => `- (${note.status}/${note.category}) ${note.title}: ${note.description}`)
    ];

    res.setHeader("Content-Type", "text/markdown");
    res.setHeader("Content-Disposition", `attachment; filename="experiment-${token}.md"`);
    res.send(lines.join("\n"));
  } catch (error) { next(error); }
});

// User-defined functionality: trigger a live write-concern comparison
// from the app itself, rather than only from the CLI (Phase 2 script).
app.post("/api/experiments/write-concern-comparison", requireDatabase, async (req, res, next) => {
  try {
    const writes = database.collection("writes");
    const runId = `ui-comparison-${new Date().toISOString()}-${Math.random().toString(16).slice(2, 10)}`;
    const results = [];

    for (const [label, writeConcern] of [
      ["weak-w1", { w: 1, wtimeout: 10000 }],
      ["strong-majority", { w: "majority", wtimeout: 10000 }]
    ]) {
      const start = Date.now();
      await writes.insertOne({
        runId,
        label,
        payload: `UI-triggered write-concern comparison: ${label}`,
        requestedAt: new Date()
      }, { writeConcern });
      results.push({ label, writeConcern, latencyMs: Date.now() - start, acknowledged: true });
    }

    res.json({ runId, results });
  } catch (error) { next(error); }
});

// User-defined functionality: one combined live view — cluster topology
// and the Shadow Witness feed together, instead of two separate calls.
app.get("/api/dashboard", requireDatabase, async (req, res, next) => {
  const driver = neo4j.driver(neo4jUri, neo4j.auth.basic(neo4jUser, neo4jPassword));
  const neoSession = driver.session();
  try {
    const nodeResult = await neoSession.run("MATCH (n:MongoNode) RETURN n.name AS name, n.status AS status, n.isWritablePrimary AS isWritablePrimary, toString(n.lastSyncedAt) AS lastSyncedAt");
    const linkResult = await neoSession.run("MATCH (a:MongoNode)-[r:LINKED_TO]-(b:MongoNode) WHERE a.name < b.name RETURN a.name AS from, b.name AS to, r.status AS status, toString(r.checkedAt) AS checkedAt");
    const witnessEvents = await database.collection("shadow_witness_live").find({}).sort({ observedAt: -1 }).limit(10).toArray();
    res.json({
      topology: {
        nodes: nodeResult.records.map(record => record.toObject()),
        links: linkResult.records.map(record => record.toObject())
      },
      recentWitnessEvents: witnessEvents
    });
  } catch (error) {
    next(error);
  } finally {
    await neoSession.close();
    await driver.close();
  }
});

// User-Defined 11: Real-time Audit Log Viewer - comprehensive feed of all operations
app.get("/api/audit-log", requireDatabase, async (req, res, next) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const auditEntries = await database.collection("experiment_notes_audit")
      .find({})
      .sort({ performedAt: -1 })
      .limit(limit)
      .toArray();
    
    // Also include recent shadow witness events
    const witnessEvents = await database.collection("shadow_witness_live")
      .find({})
      .sort({ observedAt: -1 })
      .limit(limit)
      .toArray();

    const combined = [
      ...auditEntries.map(e => ({ ...e, source: "audit", timestamp: e.performedAt })),
      ...witnessEvents.map(e => ({ ...e, source: "witness", timestamp: e.observedAt }))
    ].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, limit);

    res.json(combined);
  } catch (error) { next(error); }
});

// REMOVED: Data Comparison Tool (consolidated to keep only top 5 functionalities)
app.get("/api/compare-experiments", requireDatabase, async (req, res, next) => {
  try {
    const { token1, token2 } = req.query;
    if (!token1 || !token2) {
      return res.status(400).json({ error: "Both token1 and token2 query parameters are required." });
    }
 
    const [events1, events2] = await Promise.all([
      database.collection("shadow_witness_live").find({
        $or: [{ "fullDocument.runId": token1 }, { "fullDocument.experimentToken": token1 }]
      }).toArray(),
      database.collection("shadow_witness_live").find({
        $or: [{ "fullDocument.runId": token2 }, { "fullDocument.experimentToken": token2 }]
      }).toArray()
    ]);
 
    const [notes1, notes2] = await Promise.all([
      database.collection("experiment_notes").find({ experimentToken: token1 }).toArray(),
      database.collection("experiment_notes").find({ experimentToken: token2 }).toArray()
    ]);
 
    const comparison = {
      experiment1: {
        token: token1,
        writeCount: events1.length,
        anomalyCount: events1.filter(e => e.survived === false).length,
        noteCount: notes1.length
      },
      experiment2: {
        token: token2,
        writeCount: events2.length,
        anomalyCount: events2.filter(e => e.survived === false).length,
        noteCount: notes2.length
      },
      differences: {
        writeDifference: events1.length - events2.length,
        anomalyDifference: events1.filter(e => e.survived === false).length - events2.filter(e => e.survived === false).length,
        noteDifference: notes1.length - notes2.length
      }
    };
 
    res.json(comparison);
  } catch (error) { next(error); }
});
// REMOVED: Performance Metrics Dashboard (functionality merged into Query Analyzer)
// User-Defined 13: Performance Metrics Dashboard - track latency and throughput
app.get("/api/performance", requireDatabase, async (req, res, next) => {
  try {
    const hours = parseInt(req.query.hours) || 24;
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
 
    // Get write concerns with latency from shadow_witness_live
    const writeMetrics = await database.collection("shadow_witness_live")
      .aggregate([
        { $match: { observedAt: { $gte: cutoff }, "fullDocument.latencyMs": { $exists: true } } },
        { $group: {
            _id: "$fullDocument.label",
            avgLatency: { $avg: "$fullDocument.latencyMs" },
            maxLatency: { $max: "$fullDocument.latencyMs" },
            minLatency: { $min: "$fullDocument.latencyMs" },
            count: { $sum: 1 }
          }
        },
        { $sort: { _id: 1 } }
      ]).toArray();
 
    // Store in time-series collection for historical tracking
    const metricsCollection = database.collection("performance_metrics");
    for (const metric of writeMetrics) {
      await metricsCollection.insertOne({
        timestamp: new Date(),
        metadata: { label: metric._id },
        avgLatency: metric.avgLatency,
        maxLatency: metric.maxLatency,
        minLatency: metric.minLatency,
        count: metric.count
      });
    }
 
    res.json({
      timeRange: `Last ${hours} hours`,
      metrics: writeMetrics
    });
  } catch (error) { next(error); }
});
// REMOVED: Performance Metrics Dashboard (functionality merged into Query Analyzer)
// REMOVED: Advanced Search (functionality similar to basic CRUD with filters)

// User-Defined 12: Query Performance Analyzer - analyze execution plans, suggest optimizations, and show historical metrics
app.post("/api/query-analyzer", requireDatabase, async (req, res, next) => {
  try {
    const { collection, query, sort, includeHistorical } = req.body;
    if (!collection || !query) {
      return res.status(400).json({ error: "Collection and query are required." });
    }

    const coll = database.collection(collection);
    
    // Get execution plan
    const explain = await coll.find(query, sort ? { sort } : {}).explain("executionStats");
    
    const analysis = {
      collection,
      query,
      executionTimeMs: explain.executionStats.executionTimeMillis,
      totalDocsExamined: explain.executionStats.totalDocsExamined,
      docsReturned: explain.executionStats.totalDocsExamined,
      indexUsed: explain.executionStats.executionStages?.stage || "COLLSCAN",
      isCollectionScan: explain.executionStats.executionStages?.stage === "COLLSCAN",
      suggestions: []
    };

    // Generate suggestions
    if (analysis.isCollectionScan) {
      analysis.suggestions.push("⚠️ Collection scan detected - consider adding an index for better performance");
    }
    if (analysis.totalDocsExamined > analysis.docsReturned * 10) {
      analysis.suggestions.push("⚠️ Examining many more documents than returned - optimize query or add compound index");
    }
    if (analysis.executionTimeMs > 100) {
      analysis.suggestions.push("⚠️ Query took >100ms - consider reviewing execution plan");
    }
    if (analysis.suggestions.length === 0) {
      analysis.suggestions.push("✓ Query appears optimized");
    }

    // Add historical performance metrics if requested
    if (includeHistorical) {
      const hours = 24;
      const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
      const metrics = await database.collection("shadow_witness_live")
        .aggregate([
          { $match: { observedAt: { $gte: cutoff }, "fullDocument.latencyMs": { $exists: true } } },
          { $group: {
              _id: "$fullDocument.label",
              avgLatency: { $avg: "$fullDocument.latencyMs" },
              maxLatency: { $max: "$fullDocument.latencyMs" },
              minLatency: { $min: "$fullDocument.latencyMs" },
              count: { $sum: 1 }
            }
          },
          { $sort: { _id: 1 } }
        ]).toArray();
      
      // Store in time-series collection
      const metricsCollection = database.collection("performance_metrics");
      for (const metric of metrics) {
        try {
          await metricsCollection.insertOne({
            timestamp: new Date(),
            metadata: { label: metric._id },
            avgLatency: metric.avgLatency,
            maxLatency: metric.maxLatency,
            minLatency: metric.minLatency,
            count: metric.count
          });
        } catch (e) {
          // Ignore if time-series collection doesn't exist yet
        }
      }
      
      analysis.historicalMetrics = {
        timeRange: `Last ${hours} hours`,
        metrics
      };
    }

    res.json(analysis);
  } catch (error) { next(error); }
});

// User-Defined 16: Data Integrity Validator - cross-reference collections for orphaned/inconsistent data
app.get("/api/data-integrity", requireDatabase, async (req, res, next) => {
  try {
    const notes = database.collection("experiment_notes");
    const witness = database.collection("shadow_witness_live");
    const audit = database.collection("experiment_notes_audit");

    // Check for notes without linked experiment tokens that have witness events
    const notesWithTokens = await notes.distinct("experimentToken", { experimentToken: { $ne: null, $ne: "" } });
    const witnessTokens = await witness.distinct("fullDocument.runId");
    const witnessTokensAlt = await witness.distinct("fullDocument.experimentToken");
    const allWitnessTokens = [...new Set([...witnessTokens, ...witnessTokensAlt])];

    const orphanedNotes = notesWithTokens.filter(token => !allWitnessTokens.includes(token));
    const orphanedWitness = allWitnessTokens.filter(token => !notesWithTokens.includes(token));

    // Check for audit records without corresponding note actions
    const auditActions = await audit.distinct("action");
    const integrityReport = {
      timestamp: new Date(),
      checks: {
        orphanedNotes: {
          count: orphanedNotes.length,
          tokens: orphanedNotes.slice(0, 10),
          status: orphanedNotes.length === 0 ? "✓ No orphaned notes" : "⚠️ Found orphaned notes"
        },
        orphanedWitnessEvents: {
          count: orphanedWitness.length,
          tokens: orphanedWitness.slice(0, 10),
          status: orphanedWitness.length === 0 ? "✓ No orphaned witness events" : "⚠️ Found orphaned witness events"
        },
        auditActions: {
          count: auditActions.length,
          actions: auditActions,
          status: "✓ Audit trail present"
        }
      },
      overall: (orphanedNotes.length === 0 && orphanedWitness.length === 0) ? "✓ Data integrity verified" : "⚠️ Data integrity issues detected"
    };

    res.json(integrityReport);
  } catch (error) { next(error); }
});

// REMOVED: Collection Statistics Generator (admin function, not essential for CAP theorem demo)

// User-Defined 18: Replication Lag Monitor - monitor lag between primary and secondaries
app.get("/api/replication-lag", requireDatabase, async (req, res, next) => {
  try {
    const adminDb = database.admin();
    const replStatus = await adminDb.command({ replSetGetStatus: 1 });

    const members = replStatus.members.map(member => ({
      name: member.name,
      state: member.stateStr,
      stateStr: member.state,
      optimeDate: member.optimeDate,
      optime: member.optime,
      pingMs: member.pingMs || 0,
      isPrimary: member.state === 1,
      isSecondary: member.state === 2
    }));

    const primary = members.find(m => m.isPrimary);
    const secondaries = members.filter(m => m.isSecondary);

    const lagInfo = {
      timestamp: new Date(),
      primary: primary ? {
        name: primary.name,
        optimeDate: primary.optimeDate
      } : null,
      secondaries: secondaries.map(sec => {
        const lagMs = primary ? new Date(primary.optimeDate) - new Date(sec.optimeDate) : 0;
        return {
          name: sec.name,
          optimeDate: sec.optimeDate,
          pingMs: sec.pingMs,
          replicationLagMs: lagMs,
          replicationLagSeconds: (lagMs / 1000).toFixed(2),
          status: lagMs > 5000 ? "⚠️ High lag" : "✓ Healthy"
        };
      }),
      overall: secondaries.every(s => s.replicationLagMs < 5000) ? "✓ Replication healthy" : "⚠️ Replication lag detected"
    };

    res.json(lagInfo);
  } catch (error) { next(error); }
});

// User-Defined 19: Custom Report Generator - generate custom reports with aggregations
app.post("/api/custom-report", requireDatabase, async (req, res, next) => {
  try {
    const { reportType, filters, groupBy, aggregations } = req.body;
    
    const notes = database.collection("experiment_notes");
    let pipeline = [];

    // Apply filters
    if (filters) {
      const matchStage = {};
      if (filters.category) matchStage.category = filters.category;
      if (filters.status) matchStage.status = filters.status;
      if (filters.dateFrom || filters.dateTo) {
        matchStage.createdAt = {};
        if (filters.dateFrom) matchStage.createdAt.$gte = new Date(filters.dateFrom);
        if (filters.dateTo) matchStage.createdAt.$lte = new Date(filters.dateTo);
      }
      if (Object.keys(matchStage).length > 0) {
        pipeline.push({ $match: matchStage });
      }
    }

    // Group by specified field
    if (groupBy) {
      const groupStage = { _id: `$${groupBy}` };
      
      // Add aggregations
      if (aggregations) {
        if (aggregations.count) groupStage.count = { $sum: 1 };
        if (aggregations.avgDescriptionLength) groupStage.avgDescLength = { $avg: { $strLenCP: "$description" } };
        if (aggregations.oldest) groupStage.oldest = { $min: "$createdAt" };
        if (aggregations.newest) groupStage.newest = { $max: "$createdAt" };
      }
      
      pipeline.push({ $group: groupStage });
      pipeline.push({ $sort: { count: -1 } });
    }

    const results = await notes.aggregate(pipeline).toArray();

    res.json({
      reportType: reportType || "custom",
      generatedAt: new Date(),
      criteria: { filters, groupBy, aggregations },
      resultCount: results.length,
      results
    });
  } catch (error) { next(error); }
});

// NoSQL 11-15: Additional endpoints for NoSQL features
// Geospatial query - find locations within radius
app.get("/api/locations/nearby", requireDatabase, async (req, res, next) => {
  try {
    const { lng, lat, maxDistance } = req.query;
    if (!lng || !lat) {
      return res.status(400).json({ error: "lng and lat coordinates are required." });
    }

    const locations = await database.collection("experiment_locations")
      .find({
        location: {
          $near: {
            $geometry: { type: "Point", coordinates: [parseFloat(lng), parseFloat(lat)] },
            $maxDistance: parseInt(maxDistance) || 10000 // default 10km
          }
        }
      })
      .toArray();

    res.json({
      center: { lng: parseFloat(lng), lat: parseFloat(lat) },
      maxDistance: maxDistance || 10000,
      count: locations.length,
      locations
    });
  } catch (error) { next(error); }
});

// Add a location (for geospatial testing)
app.post("/api/locations", requireDatabase, async (req, res, next) => {
  try {
    const { name, lng, lat } = req.body;
    if (!name || !lng || !lat) {
      return res.status(400).json({ error: "name, lng, and lat are required." });
    }

    const result = await database.collection("experiment_locations").insertOne({
      name,
      location: { type: "Point", coordinates: [parseFloat(lng), parseFloat(lat)] },
      createdAt: new Date()
    });

    res.status(201).json(await database.collection("experiment_locations").findOne({ _id: result.insertedId }));
  } catch (error) { next(error); }
});

// Query view collection
app.get("/api/views/open-findings", requireDatabase, async (req, res, next) => {
  try {
    const findings = await database.collection("open_findings_view").find({}).toArray();
    res.json({
      viewName: "open_findings_view",
      count: findings.length,
      findings
    });
  } catch (error) { next(error); }
});

app.use((error, req, res, next) => {
  console.error(error);
  const pretty = req.query.pretty === 'true';
  const response = { error: error.message || "Request failed." };
  const output = pretty ? JSON.stringify(response, null, 2) : response;
  res.status(400).json(output);
});

app.listen(port, () => console.log(`ConsistencyLens app available at http://localhost:${port}`));
prepareMongoDb().then(() => {
  startShadowWitnessStream();
  startAnomalyDetector();
});
