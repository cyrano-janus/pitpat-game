import type { ThreatLevel } from "../core/threat";
import { useHudState } from "./store";

const THREAT_LABELS: Record<ThreatLevel, string> = {
  ruhe: "Ruhe",
  gewittert: "Gewittert",
  verfolgung: "Verfolgung",
  griffweite: "Griffweite",
};

const THREAT_COLORS: Record<ThreatLevel, string> = {
  ruhe: "#5ac16b",
  gewittert: "#d8c23a",
  verfolgung: "#e07a2b",
  griffweite: "#e0342b",
};

export function Hud(): JSX.Element {
  const { speedKmh, distanceM, threatLevel, gapM, supplies } = useHudState();

  return (
    <div style={styles.root}>
      <div style={styles.readout}>
        <div style={styles.speed}>{speedKmh.toFixed(1)} km/h</div>
        <div style={styles.distance}>{formatDistance(distanceM)}</div>
        <div style={styles.supplies}>◆ {supplies}</div>
      </div>

      <div style={styles.threatContainer}>
        <div style={styles.threatBar}>
          <div
            style={{
              ...styles.threatFill,
              width: `${threatFillPercent(threatLevel)}%`,
              backgroundColor: THREAT_COLORS[threatLevel],
            }}
          />
        </div>
        <span style={styles.threatLabel}>
          {THREAT_LABELS[threatLevel]} · {gapM.toFixed(0)} m
        </span>
      </div>
    </div>
  );
}

function formatDistance(distanceM: number): string {
  if (distanceM < 1000) return `${distanceM.toFixed(0)} m`;
  return `${(distanceM / 1000).toFixed(2)} km`;
}

function threatFillPercent(level: ThreatLevel): number {
  switch (level) {
    case "ruhe":
      return 25;
    case "gewittert":
      return 50;
    case "verfolgung":
      return 75;
    case "griffweite":
      return 100;
  }
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    position: "fixed",
    inset: 0,
    pointerEvents: "none",
    fontFamily: "sans-serif",
    color: "#eee",
  },
  readout: {
    position: "absolute",
    top: 12,
    right: 12,
    textAlign: "right",
    textShadow: "0 1px 3px rgba(0,0,0,0.8)",
  },
  speed: {
    fontSize: 28,
    fontWeight: 700,
  },
  distance: {
    fontSize: 14,
    opacity: 0.8,
  },
  supplies: {
    fontSize: 16,
    marginTop: 4,
    color: "#8fd6ff",
  },
  threatContainer: {
    position: "absolute",
    bottom: 24,
    left: "50%",
    transform: "translateX(-50%)",
    width: 240,
    textAlign: "center",
  },
  threatBar: {
    position: "relative",
    height: 10,
    borderRadius: 5,
    background: "rgba(0,0,0,0.5)",
    overflow: "hidden",
  },
  threatFill: {
    position: "absolute",
    inset: 0,
    transition: "width 0.6s ease, background-color 0.6s ease",
  },
  threatLabel: {
    display: "inline-block",
    marginTop: 6,
    whiteSpace: "nowrap",
    fontSize: 12,
    textShadow: "0 1px 3px rgba(0,0,0,0.8)",
  },
};
