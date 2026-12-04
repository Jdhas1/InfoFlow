/**
 * Line routing for the Atlas (new in stage 9; the prototype drew every line from the middle of a box
 * side, straight through anything in the way).
 *
 * Each line gets:
 * 1. its own start and end point ("port") on the side of its box, so lines never share an end;
 * 2. a right-angled path that bends around other boxes and their labels instead of passing behind them;
 * 3. its own lane: paths that would run on top of an earlier line are pushed a few units aside.
 *
 * Pure geometry, no drawing, so it can be tested on its own.
 */

export interface Pt {
  x: number;
  y: number;
}

/** A box on the board: centre, half-size, and the half-width of its name label (drawn underneath). */
export interface Box {
  id: string;
  x: number;
  y: number;
  r: number;
  hw: number;
}

export interface LineReq {
  a: string;
  b: string;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Seg {
  h: boolean;
  c: number;
  lo: number;
  hi: number;
}

/** How far a line leaves its box before it may turn. */
export const STUB = 14;
/** Spacing between neighbouring ports on one side of a box, at most. */
const PORT_GAP = 9;
/** Clearance kept around boxes. */
const PAD = 6;
/** Height of the name label under a box. */
const LABEL_H = 30;
/** Distance between parallel lanes. */
const LANE = 8;

const HIT = 4000;
const BEND = 22;

/** The areas a line must not cross: each box (with clearance) and the label under it. */
export function obstaclesOf(b: Box): Rect[] {
  return [
    { x0: b.x - b.r - PAD, x1: b.x + b.r + PAD, y0: b.y - b.r - PAD, y1: b.y + b.r + PAD },
    { x0: b.x - b.hw - 2, x1: b.x + b.hw + 2, y0: b.y + b.r + PAD, y1: b.y + b.r + LABEL_H },
  ];
}

/** Does the straight, axis-aligned segment a-b pass through the inside of r? */
export function segHitsRect(a: Pt, b: Pt, r: Rect): boolean {
  if (Math.abs(a.y - b.y) < 0.01) return a.y > r.y0 && a.y < r.y1 && Math.max(a.x, b.x) > r.x0 && Math.min(a.x, b.x) < r.x1;
  return a.x > r.x0 && a.x < r.x1 && Math.max(a.y, b.y) > r.y0 && Math.min(a.y, b.y) < r.y1;
}

function toSegs(pts: Pt[]): Seg[] {
  const out: Seg[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01) continue;
    const h = Math.abs(a.y - b.y) < 0.01;
    out.push(h ? { h, c: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) } : { h, c: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) });
  }
  return out;
}

/** Drop repeated points and points in the middle of a straight run. */
export function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01) continue;
    out.push(p);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3) as [Pt, Pt, Pt];
      const straight = (Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01);
      if (!straight) break;
      out.splice(out.length - 2, 1);
    }
  }
  return out;
}

/**
 * Route every line. `full` = search for the clearest path (when the board is still);
 * otherwise a quick direct path (while a box is being dragged).
 */
export function routeLines(boxes: Record<string, Box>, lines: LineReq[], full = true): (Pt[] | null)[] {
  const result: (Pt[] | null)[] = lines.map(() => null);

  // 1. which side of each box every line uses
  const sides = lines.map((l) => {
    const A = boxes[l.a], B = boxes[l.b];
    if (!A || !B || l.a === l.b) return null;
    const dx = B.x - A.x;
    if (Math.abs(dx) > A.r + B.r + 2 * STUB + LANE) {
      const s = dx > 0 ? 1 : -1;
      return { sa: s, sb: -s };
    }
    // stacked in the same column: loop out to the right and back in
    return { sa: 1, sb: 1 };
  });

  // 2. spread the ends on each side, ordered by where the other end is, so they don't cross at the box
  const ends: Record<string, { i: number; end: "a" | "b"; oy: number; ox: number }[]> = {};
  lines.forEach((l, i) => {
    const sd = sides[i];
    if (!sd) return;
    const A = boxes[l.a]!, B = boxes[l.b]!;
    (ends[`${l.a}|${sd.sa}`] ??= []).push({ i, end: "a", oy: B.y, ox: B.x });
    (ends[`${l.b}|${sd.sb}`] ??= []).push({ i, end: "b", oy: A.y, ox: A.x });
  });
  const port: { a?: Pt; b?: Pt }[] = lines.map(() => ({}));
  for (const [key, list] of Object.entries(ends)) {
    const [id, sideS] = key.split("|") as [string, string];
    const bx = boxes[id]!, side = Number(sideS);
    list.sort((p, q) => p.oy - q.oy || p.ox - q.ox || p.i - q.i || (p.end < q.end ? -1 : 1));
    const n = list.length, span = Math.max(0, bx.r * 2 - 8);
    const gap = n > 1 ? Math.min(PORT_GAP, span / (n - 1)) : 0;
    list.forEach((p, k) => {
      port[p.i]![p.end] = { x: bx.x + side * bx.r, y: bx.y + (k - (n - 1) / 2) * gap };
    });
  }

  // 3. paths, shortest first, each avoiding boxes and the lines already placed
  const obstacles: Rect[] = Object.values(boxes).flatMap(obstaclesOf);
  const placed: Seg[] = [];
  const order = lines.map((_, i) => i).filter((i) => sides[i]);
  const span = (i: number) => {
    const p = port[i]!;
    return Math.abs(p.a!.x - p.b!.x) + Math.abs(p.a!.y - p.b!.y);
  };
  order.sort((i, j) => span(i) - span(j) || i - j);

  const cost = (mid: Pt[]): number => {
    let c = 0;
    const segs = toSegs(mid);
    for (let i = 1; i < mid.length; i++) {
      const a = mid[i - 1]!, b = mid[i]!;
      c += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      for (const r of obstacles) if (segHitsRect(a, b, r)) c += HIT;
    }
    c += Math.max(0, segs.length - 1) * BEND;
    for (const s of segs)
      for (const t of placed) {
        if (s.h === t.h) {
          const d = Math.abs(s.c - t.c);
          if (d >= LANE * 0.6) continue;
          const ov = Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo);
          if (ov > 0) c += ov * (d < 1 ? 6 : 3);
        } else if (t.c > s.lo + 0.5 && t.c < s.hi - 0.5 && s.c > t.lo + 0.5 && s.c < t.hi - 0.5) c += 12;
      }
    return c;
  };

  for (const i of order) {
    const { sa: ds, sb: dt } = sides[i]!;
    const P0 = port[i]!.a!, P1 = port[i]!.b!;
    const S = { x: P0.x + ds * STUB, y: P0.y }, T = { x: P1.x + dt * STUB, y: P1.y };
    const okM = (m: number) => (m - S.x) * ds >= -0.01 && (m - T.x) * dt >= -0.01;
    const viaM = (m: number): Pt[] => [S, { x: m, y: S.y }, { x: m, y: T.y }, T];

    let best: Pt[];
    if (!full) {
      const m = ds === -dt ? (S.x + T.x) / 2 : (ds > 0 ? Math.max(S.x, T.x) : Math.min(S.x, T.x)) + ds * 2 * LANE;
      best = viaM(m);
    } else {
      const lo = Math.min(S.x, T.x), hi = Math.max(S.x, T.x);
      const xs = new Set<number>();
      for (let k = 0; k <= 5; k++) { xs.add(S.x + ds * k * LANE); xs.add(T.x + dt * k * LANE); }
      const step = Math.max(LANE, (hi - lo) / 60);
      for (let x = lo; x <= hi; x += step) xs.add(Math.round(x));
      const yLo = Math.min(S.y, T.y) - 60, yHi = Math.max(S.y, T.y) + 60;
      for (const r of obstacles) if (r.y1 > yLo && r.y0 < yHi) { xs.add(r.x0 - LANE); xs.add(r.x1 + LANE); }
      let bestC = Infinity;
      best = viaM(ds === -dt ? (S.x + T.x) / 2 : S.x + ds * 2 * LANE);
      for (const m of xs) {
        if (!okM(m)) continue;
        const mid = viaM(m), c = cost(mid);
        if (c < bestC) { bestC = c; best = mid; }
      }
      if (bestC >= HIT) {
        // still blocked: go out, along a clear channel above or below, and back in
        const ys = new Set<number>([S.y, T.y]);
        const xLo = lo - 220, xHi = hi + 220;
        let top = Infinity, bottom = -Infinity;
        for (const r of obstacles) {
          if (r.x1 < xLo || r.x0 > xHi) continue;
          ys.add(r.y0 - LANE); ys.add(r.y1 + LANE);
          top = Math.min(top, r.y0); bottom = Math.max(bottom, r.y1);
        }
        if (Number.isFinite(top)) { ys.add(top - 3 * LANE); ys.add(bottom + 3 * LANE); }
        const m1s: number[] = [], m2s: number[] = [];
        for (let k = 0; k <= 4; k++) { m1s.push(S.x + ds * k * LANE); m2s.push(T.x + dt * k * LANE); }
        for (const yc of ys)
          for (const m1 of m1s)
            for (const m2 of m2s) {
              const mid = [S, { x: m1, y: S.y }, { x: m1, y: yc }, { x: m2, y: yc }, { x: m2, y: T.y }, T];
              const c = cost(mid);
              if (c < bestC) { bestC = c; best = mid; }
            }
      }
    }
    const pts = simplify([P0, ...best, P1]);
    placed.push(...toSegs(pts));
    result[i] = pts;
  }
  return result;
}

/** Distance from a point to a path, for picking a line under the pointer. */
export function distToPath(p: Pt, pts: Pt[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}
