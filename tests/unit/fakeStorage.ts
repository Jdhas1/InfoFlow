/** A pretend browser storage we can fill up or break on purpose. */
export class FakeStorage implements Storage {
  data = new Map<string, string>();
  limit = Infinity;
  blocked = false;
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { if (this.blocked) throw new DOMException("no", "SecurityError"); return this.data.get(k) ?? null; }
  removeItem(k: string) { this.data.delete(k); }
  setItem(k: string, v: string) {
    if (this.blocked) throw new DOMException("no", "SecurityError");
    const size = [...this.data.entries()].filter(([x]) => x !== k).reduce((s, [, x]) => s + x.length, 0) + v.length;
    if (size > this.limit) throw new DOMException("full", "QuotaExceededError");
    this.data.set(k, v);
  }
}

