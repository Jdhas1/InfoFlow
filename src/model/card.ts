/**
 * How a recorded action reads on its card: a sentence broken into parts so each can be styled
 * (who, verb, information chips, container chips, and red "missing" markers).
 * Ported from cardParts() in the prototype.
 */
import { byId } from "./map";
import type { Action, IfmMap } from "./types";
import { kindLabel, MB, VB } from "./vocab";

export type PartKind = "word" | "who" | "verb" | "info" | "cont" | "miss" | "fail";

export interface CardPart {
  kind: PartKind;
  text: string;
}

export function cardParts(m: IfmMap, a: Action): CardPart[] {
  const v = VB[a.verb];
  const P: CardPart[] = [];
  const word = (text: string) => P.push({ kind: "word", text });
  const who = (text: string) => P.push({ kind: "who", text });
  const miss = (text: string) => P.push({ kind: "miss", text });
  const cont = (id: string) => P.push({ kind: "cont", text: byId(m.containers, id)?.name ?? "?" });

  const w = byId(m.performers, a.who);
  if (w) {
    who(w.name);
    word(`(${kindLabel(w.kind).toLowerCase()})`);
  } else miss("who?");
  P.push({ kind: "verb", text: v.k === "copy" && a.method ? MB[a.method].word : v.word });
  if (v.k === "copy" && !a.method) miss("how?");
  if (v.group === "container") a.objects.forEach(cont);
  else a.items.forEach((i) => P.push({ kind: "info", text: byId(m.information, i.info)?.name ?? "?" }));
  if (v.fromWho) {
    word("from");
    const s = byId(m.performers, a.fromWho);
    if (s) who(s.name);
    else miss("whom?");
  }
  const fw = a.verb === "check" ? (a.from.length > 1 ? "against" : "at") : "from";
  if (a.from.length) {
    word(fw);
    a.from.forEach(cont);
  } else if (v.from === "req") {
    word(fw);
    miss("where?");
  }
  if (a.to.length) {
    word(a.verb === "print" ? "as" : a.verb === "check" ? "result into" : "into");
    a.to.forEach(cont);
  } else if (v.to === "req") {
    word(a.verb === "print" ? "as" : "into");
    miss("where?");
  }
  if (v.toWho && (!v.toWhoOpt || a.toWho)) {
    word(a.verb === "check" ? "result to" : "to");
    const r = byId(m.performers, a.toWho);
    if (r) who(r.name);
    else miss("whom?");
  }
  if (v.onFail) {
    word("· if it fails:");
    if (a.onFail) P.push({ kind: "fail", text: a.onFail });
    else miss("not known");
  }
  return P;
}

/** "per Dave · interview", or a warning when nobody is recorded as the source. */
export function toldLine(a: Action): string {
  return a.toldBy ? `per ${a.toldBy}${a.channel ? ` · ${a.channel.toLowerCase()}` : ""}` : "Nobody recorded as telling us this";
}
