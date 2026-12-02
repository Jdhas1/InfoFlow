/**
 * Facts and edits behind the side panel (Containers, Information, Who) and the "What's on it" cards.
 * Ported from the prototype's libContainers / libInfo / libWho / contentsCards.
 */
import { facts, fkey, type Facts } from "./gaps";
import { byId, ensureContainer, ensurePerformer, nest, stepIdx } from "./map";
import { ci, clean } from "./text";
import type { Container, IfmMap } from "./types";

export interface FieldUse {
  id: string;
  name: string;
  /** Some action fills or reads it here. */
  used: boolean;
}

export interface ContainerSummary {
  fields: FieldUse[];
  /** Information written into it that it isn't listed as holding. */
  extra: string[];
  /** Step numbers (1-based) where an action touches it. */
  steps: number[];
  subs: Container[];
  parent: Container | null;
  owner: string;
}

export function containerSummary(m: IfmMap, c: Container, F: Facts = facts(m)): ContainerSummary {
  return {
    fields: c.fields.map((f) => ({
      id: f,
      name: byId(m.information, f)?.name ?? "?",
      used: F.writes.has(fkey(c.id, f)) || F.reads.has(fkey(c.id, f)),
    })),
    extra: m.information.filter((i) => F.writes.has(fkey(c.id, i.id)) && !c.fields.includes(i.id)).map((i) => i.name),
    steps: [...(F.touched.get(c.id) ?? [])].map((s) => stepIdx(m, s) + 1).filter((n) => n > 0).sort((a, b) => a - b),
    subs: m.containers.filter((x) => x.parentId === c.id),
    parent: byId(m.containers, c.parentId),
    owner: byId(m.performers, c.ownerId)?.name ?? "",
  };
}

export function infoSummary(m: IfmMap, infoId: string): { actions: number; holders: number } {
  return {
    actions: m.actions.filter((a) => a.items.some((x) => x.info === infoId)).length,
    holders: m.containers.filter((c) => c.fields.includes(infoId)).length,
  };
}

type Named = "information" | "containers" | "performers";

/** Rename something. An empty name is ignored (it would make the item impossible to find). */
export function rename(m: IfmMap, list: Named, id: string, name: string): boolean {
  const n = clean(name);
  const x = byId<{ id: string; name: string }>(m[list], id);
  if (!x || !n) return false;
  x.name = n;
  return true;
}

/** Set who keeps a container up to date (blank clears it). */
export function setOwner(m: IfmMap, containerId: string, name: string): void {
  const c = byId(m.containers, containerId);
  if (!c) return;
  c.ownerId = clean(name) ? (ensurePerformer(m, name, "role")?.id ?? null) : null;
}

/**
 * Put a container inside another, by name (blank takes it out). Returns a plain error, or "".
 */
export function setParent(m: IfmMap, containerId: string, parentName: string): string {
  const c = byId(m.containers, containerId);
  if (!c) return "";
  const val = clean(parentName);
  if (!val) {
    nest(m, c, null);
    return "";
  }
  if (ci(val) === ci(c.name)) return "A container can't sit inside itself.";
  const p = ensureContainer(m, val);
  if (!p) return "";
  return nest(m, c, p.id) ? "" : `${c.name} already holds ${p.name}, so it can't also sit inside it.`;
}

/** Remove a piece of information from a container's list. */
export function removeField(m: IfmMap, containerId: string, infoId: string): void {
  const c = byId(m.containers, containerId);
  if (c) c.fields = c.fields.filter((x) => x !== infoId);
}

/** The container names in a draft (objects, from, to), each once, in order. */
export function draftContainers(names: string[]): string[] {
  const out: string[] = [];
  for (const n of names) if (clean(n) && !out.some((x) => ci(x) === ci(n))) out.push(clean(n));
  return out;
}
