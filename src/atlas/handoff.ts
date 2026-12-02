/**
 * Opening the Atlas in its own browser tab. The map is handed over through this browser's
 * storage (as the prototype did with "ifm-atlas-handoff"); nothing leaves the computer.
 */
import type { AtlasData } from "./convert";

export const HANDOFF_KEY = "ifm-atlas-handoff";
export const ATLAS_HASH = "#atlas";

export function saveHandoff(d: AtlasData): boolean {
  try {
    localStorage.setItem(HANDOFF_KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

/** The map handed over by Intake, or null if there is none or it is unreadable. */
export function readHandoff(): AtlasData | null {
  try {
    const d = JSON.parse(localStorage.getItem(HANDOFF_KEY) ?? "null") as Partial<AtlasData> | null;
    if (!d || typeof d !== "object") return null;
    if (!Array.isArray(d.containers) || !Array.isArray(d.steps) || !Array.isArray(d.transfers)) return null;
    return {
      version: 1, name: typeof d.name === "string" ? d.name : "Untitled map",
      steps: d.steps, methods: Array.isArray(d.methods) ? d.methods : [], containers: d.containers,
      information: Array.isArray(d.information) ? d.information : [], transfers: d.transfers,
      checks: Array.isArray(d.checks) ? d.checks : [],
    };
  } catch {
    return null;
  }
}

export function openAtlasTab(d: AtlasData) {
  saveHandoff(d);
  window.open(`${location.pathname}${location.search}${ATLAS_HASH}`, "_blank", "noopener");
}
