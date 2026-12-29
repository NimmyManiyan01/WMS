import { useState } from "react";
import { MasterCampusLayout, type PreviewView } from "./MasterCampusLayout";
import { ENVIRONMENT_LAYOUTS, validateEnvironmentLayout } from "./environmentLayout";

const BUTTONS: readonly { id: PreviewView; label: string }[] = [
  { id: "isometric", label: "Isometric overview" },
  { id: "top", label: "Top-down plan" },
  { id: "operations", label: "Operations group" },
  { id: "offices", label: "Office group" },
];

export function MasterEnvironmentPreview() {
  const [view, setView] = useState<PreviewView>(() => {
    const requested = new URLSearchParams(window.location.search).get("view");
    return BUTTONS.some(({ id }) => id === requested) ? requested as PreviewView : "isometric";
  });
  const layoutErrors = validateEnvironmentLayout();
  return (
    <main style={{ height: "100dvh", width: "100%", background: "#172329", color: "#eef4f4", fontFamily: "Inter, Segoe UI, sans-serif", overflow: "hidden" }}>
      <header style={{ position: "absolute", zIndex: 2, left: 20, top: 16, right: 20, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 18, pointerEvents: "none" }}>
        <div style={{ maxWidth: 480, padding: "14px 16px", background: "rgba(12,20,24,.9)", border: "1px solid rgba(190,213,215,.28)", borderRadius: 8, boxShadow: "0 12px 32px rgba(0,0,0,.24)" }}>
          <div style={{ fontSize: 11, letterSpacing: ".18em", color: "#9bd6d4", fontWeight: 700 }}>WAREHUB360 · FOUNDATION 02</div>
          <h1 style={{ fontSize: 21, margin: "7px 0 5px", fontWeight: 650 }}>Master environment layout</h1>
          <div style={{ fontSize: 12, lineHeight: 1.5, color: "#becacc" }}>11 reusable environments · 22 checkpoint anchors · schematic blockout dimensions in metres</div>
          <div style={{ marginTop: 8, color: layoutErrors.length ? "#ff9e8e" : "#a9e3c5", fontSize: 11 }}>{layoutErrors.length ? `Layout validation: ${layoutErrors.join(" · ")}` : "Layout validation: PASS"}</div>
        </div>
        <nav aria-label="Preview camera views" style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 6, pointerEvents: "auto", padding: 8, borderRadius: 8, background: "rgba(12,20,24,.9)" }}>
          {BUTTONS.map(({ id, label }) => (
            <button key={id} type="button" onClick={() => setView(id)} aria-pressed={view === id} style={{ border: "1px solid #5c777c", borderRadius: 5, color: "#eef4f4", background: view === id ? "#176f78" : "#27383e", padding: "8px 10px", fontSize: 11, cursor: "pointer" }}>{label}</button>
          ))}
        </nav>
      </header>
      <section aria-label="Eleven-environment campus blockout" style={{ position: "absolute", inset: 0 }}>
        <MasterCampusLayout view={view} />
      </section>
      <footer style={{ position: "absolute", zIndex: 2, bottom: 14, left: 18, right: 18, display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", pointerEvents: "none" }}>
        {ENVIRONMENT_LAYOUTS.map(({ id, name, kind, checkpointIds }) => (
          <div key={id} style={{ background: "rgba(12,20,24,.88)", border: "1px solid rgba(190,213,215,.24)", borderRadius: 5, padding: "6px 8px", fontSize: 10, color: "#eef4f4" }}>
            <strong>{id} {name}</strong><div style={{ color: "#aebcbe", marginTop: 2 }}>{kind} · {checkpointIds.join(", ")}</div>
          </div>
        ))}
      </footer>
    </main>
  );
}
