"use client";
import { useEffect, useState } from "react";
import type { HealthSnapshot } from "../lib/health";

function size(bytes: number | null) {
  if (bytes === null) return "Unavailable";
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export default function HealthDashboard() {
  const [snapshot, setSnapshot] = useState<HealthSnapshot | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    const load = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      setBusy(true);
      try {
        const response = await fetch("/api/admin/health", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "Admin access required." : "Could not load health checks.");
        const data = await response.json() as HealthSnapshot;
        if (!controller.signal.aborted) { setSnapshot(data); setError(""); }
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Health checks failed.");
      } finally {
        inFlight = false;
        if (!controller.signal.aborted) setBusy(false);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    const onVisible = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [refresh]);
  return (
    <div className="admin-card">
      <div className="admin-index-controls">
        <h2>Health</h2>
        <button className="admin-btn-ghost" type="button" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!snapshot && busy && <p>Checking…</p>}
      {snapshot && <>
        <p className="admin-muted">Checked {new Date(snapshot.checkedAt).toLocaleString()} · Process uptime {Math.floor(snapshot.uptimeSeconds / 60)} minutes</p>
        <h3>Storage</h3>
        <div className="admin-form-grid">
          {Object.entries(snapshot.storage).map(([name, storage]) => <div key={name}>
            <strong>{name[0].toUpperCase() + name.slice(1)}</strong>
            <p>{size(storage.bytes)} in {storage.files} files{storage.partial ? " (incomplete scan)" : ""}</p>
            <p>{size(storage.availableBytes)} available / {size(storage.totalBytes)} filesystem capacity</p>
          </div>)}
        </div>
        <h3>Chat backups</h3>
        <p>{snapshot.backups.latest ? `${snapshot.backups.count} backups · Latest ${new Date(snapshot.backups.latest.at).toLocaleString()} · ${size(snapshot.backups.latest.bytes)}` : "No chat backups found or backup directories unavailable."}</p>
        <p className="admin-muted">Chat archives only. Full-site backup and restore status is not monitored.</p>
        <h3>Ollama</h3>
        <p>{snapshot.ollamaAvailable ? "Responding" : "Disabled or unavailable"}</p>
        <h3>Recent API errors</h3>
        <p className="admin-muted">Latest 30 HTTP 5xx responses observed by application middleware since process start. Server and framework logs remain separate.</p>
        {snapshot.errors.length ? <ul>{snapshot.errors.map((entry, index) => <li key={index}>{new Date(entry.at).toLocaleString()} · {entry.method} · HTTP {entry.status}</li>)}</ul> : <p>No errors recorded.</p>}
      </>}
    </div>
  );
}
