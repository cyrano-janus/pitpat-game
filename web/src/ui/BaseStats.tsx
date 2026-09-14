import { useEffect, useState } from "react";
import { type BaseTotals, loadBaseTotals, loadRecentSessions, type SessionRecord } from "../core/save";

/**
 * Einfache Statistik-Ansicht (M5, "Statistik ueber Sessions" aus
 * docs/PLAN.md §5). Kein Basis-Ausbau/keine Upgrades noch - das ist der
 * naechste Schritt, sobald es etwas gibt, wofuer man Supplies ausgibt.
 * Toggle per [B]-Taste.
 */
export function BaseStats(): JSX.Element | null {
  const [visible, setVisible] = useState(false);
  const [totals, setTotals] = useState<BaseTotals | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "b") setVisible((v) => !v);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (!visible) return;
    void loadBaseTotals().then(setTotals);
    void loadRecentSessions().then(setSessions);
  }, [visible]);

  if (!visible) return null;

  return (
    <div style={styles.overlay}>
      <h2 style={styles.heading}>Basis</h2>
      {totals && (
        <p>
          {totals.totalRuns} Läufe · {(totals.totalDistanceM / 1000).toFixed(1)} km gesamt ·{" "}
          {totals.totalSupplies} Supplies
        </p>
      )}

      <h3 style={styles.subheading}>Letzte Sessions</h3>
      {sessions.length === 0 && <p style={styles.hint}>Noch keine gespeicherten Sessions ([L] zum Speichern).</p>}
      <ul style={styles.list}>
        {sessions.map((s) => (
          <li key={s.id}>
            {new Date(s.endedAt).toLocaleString("de-DE")} — {s.distanceM.toFixed(0)} m,{" "}
            {s.suppliesCollected} Supplies, {s.timesCaught}× erwischt, max. {s.maxThreatLevel}
          </li>
        ))}
      </ul>

      <p style={styles.hint}>[B] zum Schließen</p>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.85)",
    color: "#eee",
    padding: 32,
    fontFamily: "sans-serif",
    pointerEvents: "auto",
    overflowY: "auto",
  },
  heading: { marginTop: 0 },
  subheading: { marginTop: 24 },
  list: { lineHeight: 1.6 },
  hint: { opacity: 0.6, marginTop: 12 },
};
