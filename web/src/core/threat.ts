/**
 * Die vier Bedrohungsstufen aus docs/PLAN.md §4. Eigene Datei, damit sowohl
 * `game/horde.ts` als auch `core/events.ts`/`ui/` den Typ nutzen koennen,
 * ohne dass `core/` von `game/` abhaengen muss.
 */
export type ThreatLevel = "ruhe" | "gewittert" | "verfolgung" | "griffweite";
