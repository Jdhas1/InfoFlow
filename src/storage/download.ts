import type { IfmMap } from "../model/types";
import { fileNameFor, serializeMap } from "./file";

/** Hand the browser a `.ifm.json` file to save. Returns false if the browser refused. */
export function downloadMap(m: IfmMap): boolean {
  try {
    const url = URL.createObjectURL(new Blob([serializeMap(m)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileNameFor(m);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
