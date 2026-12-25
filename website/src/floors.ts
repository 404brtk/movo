export const NAV_FLOORS = [
  { id: "top", key: "search", gaugeRadius: 3.5 },
  { id: "library", key: "add", gaugeRadius: 5 },
  { id: "capture", key: "capture", gaugeRadius: 7.3 },
  { id: "read", key: "read", gaugeRadius: 7.5 },
  { id: "ask", key: "ask", gaugeRadius: 7.8 },
  { id: "agents", key: "agents", gaugeRadius: 8.2 },
  { id: "local", key: "privacy", gaugeRadius: 8.5 },
] as const;

export const FLOOR_IDS = [...NAV_FLOORS.map((floor) => floor.id), "get"] as const;
