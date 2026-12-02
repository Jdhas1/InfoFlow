/**
 * Loads the approved Atlas prototype's own script (design/v3/Information Flow Atlas.dc.html) so tests
 * can check the rebuilt Atlas against it. Test-only; the prototype is never shipped.
 */
import { readFileSync } from "node:fs";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A prototype Atlas with `data` loaded the way it loads a map handed over from Intake. */
export async function loadAtlasPrototype(data: unknown): Promise<any> {
  const html = readFileSync("design/v3/Information Flow Atlas.dc.html", "utf8");
  const m = html.match(/<script type="text\/x-dc" data-dc-script[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("Atlas prototype script not found");
  const factory = new Function("DCLogic", "localStorage", "location", "fetch", `${m[1]}\nreturn { Component };`);
  class DCLogic {
    state: any = {};
    props: any;
    constructor(props: any) {
      this.props = props ?? {};
    }
    setState(p: any) {
      this.state = { ...this.state, ...p };
    }
  }
  const storage = { getItem: () => JSON.stringify(data), setItem: () => undefined };
  const api = factory(DCLogic, storage, { search: "?from=intake", hash: "" }, () => Promise.reject(new Error("no fetch")));
  const c = new api.Component({});
  await c.loadData();
  await new Promise((r) => setTimeout(r, 0));
  return c;
}
