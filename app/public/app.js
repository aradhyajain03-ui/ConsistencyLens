const form = document.querySelector("#note-form");
const fields = ["note-id", "title", "description", "category", "status"].reduce((all, id) => ({ ...all, [id]: document.querySelector(`#${id}`) }), {});
const notesBox = document.querySelector("#notes");
const message = document.querySelector("#message");
const filter = document.querySelector("#filter-status");

// Tab navigation
document.querySelectorAll(".tab").forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(`${tab.dataset.tab}-tab`).classList.add("active");
    
    // Load data for the active tab
    if (tab.dataset.tab === "audit") loadAuditLog();
    if (tab.dataset.tab === "integrity") checkDataIntegrity();
    if (tab.dataset.tab === "replication") loadReplicationLag();
  };
});

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok && response.status !== 204) throw new Error((await response.json()).error || "Request failed.");
  return response.status === 204 ? null : response.json();
}

async function loadStats() {
  const data = await request("/api/stats");
  const values = Object.fromEntries(data.map(item => [item.status, item.count]));
  document.querySelector("#open").textContent = values.open || 0;
  document.querySelector("#verified").textContent = values.verified || 0;
}

async function loadNotes() {
  const suffix = filter.value ? `?status=${encodeURIComponent(filter.value)}` : "";
  const notes = await request(`/api/notes${suffix}`);
  notesBox.replaceChildren();
  document.querySelector("#total").textContent = notes.length;
  if (!notes.length) { notesBox.textContent = "No notes yet. Add your first MongoDB-backed observation."; return; }
  for (const note of notes) {
    const node = document.querySelector("#note-template").content.cloneNode(true);
    node.querySelector(".badge").textContent = `${note.category} · ${note.status}`;
    node.querySelector("h3").textContent = note.title;
    node.querySelector("p").textContent = note.description || "No description.";
    node.querySelector("small").textContent = `Updated ${new Date(note.updatedAt).toLocaleString()}`;
    node.querySelector(".edit").onclick = () => edit(note);
    node.querySelector(".delete").onclick = () => remove(note._id);
    notesBox.append(node);
  }
}

function reset() {
  form.reset(); fields["note-id"].value = ""; document.querySelector("#form-title").textContent = "Add experiment note"; document.querySelector("#cancel").hidden = true;
}
function edit(note) {
  fields["note-id"].value = note._id; fields.title.value = note.title; fields.description.value = note.description; fields.category.value = note.category; fields.status.value = note.status;
  document.querySelector("#form-title").textContent = "Edit experiment note"; document.querySelector("#cancel").hidden = false; window.scrollTo({ top: 0, behavior: "smooth" });
}
async function remove(id) { if (!confirm("Delete this note?")) return; await request(`/api/notes/${id}`, { method: "DELETE" }); await refresh(); }
async function refresh() { try { await Promise.all([loadNotes(), loadStats()]); } catch (error) { message.textContent = error.message; } }

form.onsubmit = async event => { event.preventDefault(); message.textContent = ""; const payload = { title: fields.title.value, description: fields.description.value, category: fields.category.value, status: fields.status.value }; try { await request(fields["note-id"].value ? `/api/notes/${fields["note-id"].value}` : "/api/notes", { method: fields["note-id"].value ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); reset(); await refresh(); message.textContent = "Saved to MongoDB with majority write concern."; } catch (error) { message.textContent = error.message; } };
filter.onchange = loadNotes; document.querySelector("#cancel").onclick = reset; refresh();

// Audit Log
async function loadAuditLog() {
  try {
    const log = await request("/api/audit-log?limit=50");
    const logBox = document.querySelector("#audit-log");
    logBox.replaceChildren();
    if (!log.length) { logBox.textContent = "No audit entries yet."; return; }
    for (const entry of log) {
      const div = document.createElement("div");
      div.className = "note";
      div.innerHTML = `
        <div>
          <span class="badge">${entry.source}</span>
          <h3>${entry.action || entry.operationType || "Operation"}</h3>
          <p>${entry.category || entry.label || "No details"}</p>
          <small>${new Date(entry.timestamp).toLocaleString()}</small>
        </div>
      `;
      logBox.append(div);
    }
  } catch (error) {
    document.querySelector("#audit-log").textContent = error.message;
  }
}
document.querySelector("#refresh-audit").onclick = loadAuditLog;

// Query Performance Analyzer
document.querySelector("#query-analyzer-form").onsubmit = async event => {
  event.preventDefault();
  const collection = document.querySelector("#qa-collection").value;
  const queryJson = document.querySelector("#qa-query").value;
  const sortJson = document.querySelector("#qa-sort").value;
  const includeHistorical = document.querySelector("#qa-historical").checked;
  try {
    const query = queryJson ? JSON.parse(queryJson) : {};
    const sort = sortJson ? JSON.parse(sortJson) : null;
    const result = await request("/api/query-analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collection, query, sort, includeHistorical })
    });
    let html = `
      <h3>Query Analysis Results</h3>
      <p><strong>Collection:</strong> ${result.collection}</p>
      <p><strong>Execution Time:</strong> ${result.executionTimeMs}ms</p>
      <p><strong>Documents Examined:</strong> ${result.totalDocsExamined}</p>
      <p><strong>Index Used:</strong> ${result.indexUsed}</p>
      <p><strong>Collection Scan:</strong> ${result.isCollectionScan ? "Yes ⚠️" : "No ✓"}</p>
      <h4>Suggestions:</h4>
      <ul>${result.suggestions.map(s => `<li>${s}</li>`).join("")}</ul>
    `;
    if (result.historicalMetrics) {
      html += `
        <h4>Historical Performance Metrics</h4>
        <p><strong>Time Range:</strong> ${result.historicalMetrics.timeRange}</p>
        <table>
          <thead><tr><th>Label</th><th>Avg Latency (ms)</th><th>Max Latency (ms)</th><th>Count</th></tr></thead>
          <tbody>${result.historicalMetrics.metrics.map(m => `
            <tr>
              <td>${m._id}</td>
              <td>${m.avgLatency.toFixed(2)}</td>
              <td>${m.maxLatency}</td>
              <td>${m.count}</td>
            </tr>
          `).join("")}</tbody>
        </table>
      `;
    }
    document.querySelector("#query-analyzer-result").innerHTML = html;
  } catch (error) {
    document.querySelector("#query-analyzer-result").textContent = error.message;
  }
};

// Data Integrity Validator
async function checkDataIntegrity() {
  try {
    const result = await request("/api/data-integrity");
    document.querySelector("#integrity-result").innerHTML = `
      <h3>Data Integrity Report</h3>
      <p><strong>Overall Status:</strong> ${result.overall}</p>
      <h4>Orphaned Notes:</h4>
      <p>${result.checks.orphanedNotes.status} (${result.checks.orphanedNotes.count} found)</p>
      <h4>Orphaned Witness Events:</h4>
      <p>${result.checks.orphanedWitnessEvents.status} (${result.checks.orphanedWitnessEvents.count} found)</p>
      <h4>Audit Trail:</h4>
      <p>${result.checks.auditActions.status} (${result.checks.auditActions.count} actions)</p>
    `;
  } catch (error) {
    document.querySelector("#integrity-result").textContent = error.message;
  }
}
document.querySelector("#check-integrity").onclick = checkDataIntegrity;

// Replication Lag Monitor
async function loadReplicationLag() {
  try {
    const lag = await request("/api/replication-lag");
    const lagBox = document.querySelector("#replication-result");
    lagBox.innerHTML = `
      <h3>Replication Lag Monitor</h3>
      <p><strong>Overall Status:</strong> ${lag.overall}</p>
      <p><strong>Primary:</strong> ${lag.primary ? lag.primary.name : "No primary"}</p>
      <h4>Secondaries:</h4>
      <table>
        <thead><tr><th>Name</th><th>Ping (ms)</th><th>Lag (s)</th><th>Status</th></tr></thead>
        <tbody>${lag.secondaries.map(s => `
          <tr>
            <td>${s.name}</td>
            <td>${s.pingMs}</td>
            <td>${s.replicationLagSeconds}</td>
            <td>${s.status}</td>
          </tr>
        `).join("")}</tbody>
      </table>
    `;
  } catch (error) {
    document.querySelector("#replication-result").textContent = error.message;
  }
}
document.querySelector("#refresh-replication").onclick = loadReplicationLag;

// Custom Report Generator
document.querySelector("#report-form").onsubmit = async event => {
  event.preventDefault();
  const groupBy = document.querySelector("#report-groupby").value;
  const filtersJson = document.querySelector("#report-filters").value;
  const aggSelect = document.querySelector("#report-aggregations");
  const selectedAggs = Array.from(aggSelect.selectedOptions).map(opt => opt.value);
  
  try {
    const filters = filtersJson ? JSON.parse(filtersJson) : {};
    const aggregations = {};
    selectedAggs.forEach(agg => {
      aggregations[agg] = true;
    });
    
    const result = await request("/api/custom-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportType: "custom", filters, groupBy, aggregations })
    });
    
    document.querySelector("#report-result").innerHTML = `
      <h3>Custom Report Results</h3>
      <p><strong>Grouped By:</strong> ${groupBy}</p>
      <p><strong>Results:</strong> ${result.resultCount}</p>
      <table>
        <thead><tr><th>${groupBy}</th>${selectedAggs.map(a => `<th>${a}</th>`).join("")}</tr></thead>
        <tbody>${result.results.map(r => `
          <tr>
            <td>${r._id || "null"}</td>
            ${selectedAggs.map(a => `<td>${r[a] !== undefined ? (typeof r[a] === 'number' ? r[a].toFixed(2) : r[a]) : "N/A"}</td>`).join("")}
          </tr>
        `).join("")}</tbody>
      </table>
    `;
  } catch (error) {
    document.querySelector("#report-result").textContent = error.message;
  }
};

// Geospatial
document.querySelector("#location-form").onsubmit = async event => {
  event.preventDefault();
  const name = document.querySelector("#location-name").value;
  const lng = document.querySelector("#location-lng").value;
  const lat = document.querySelector("#location-lat").value;
  try {
    await request("/api/locations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, lng, lat })
    });
    document.querySelector("#location-form").reset();
    document.querySelector("#locations-result").textContent = "Location added successfully!";
  } catch (error) {
    document.querySelector("#locations-result").textContent = error.message;
  }
};

document.querySelector("#nearby-form").onsubmit = async event => {
  event.preventDefault();
  const distance = document.querySelector("#nearby-distance").value;
  try {
    const result = await request(`/api/locations/nearby?lng=-73.9857&lat=40.7484&maxDistance=${distance}`);
    document.querySelector("#locations-result").innerHTML = `
      <p><strong>${result.count} locations found within ${distance}m</strong></p>
      <pre>${JSON.stringify(result.locations, null, 2)}</pre>
    `;
  } catch (error) {
    document.querySelector("#locations-result").textContent = error.message;
  }
};
