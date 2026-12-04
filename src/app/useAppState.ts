/**
 * The app's state and everything that changes it: which screen is showing, the open map,
 * the maps saved on this computer, and automatic saving.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addStep, mapFromSteps, emptyMap, ordered, updateMap } from "../model/map";
import { sampleMap } from "../model/sample";
import { clean } from "../model/text";
import { NOSTEP } from "../model/types";
import type { IfmMap, Session } from "../model/types";
import type { Template } from "../model/vocab";
import { readMapText } from "../storage/file";
import { downloadMap } from "../storage/download";
import { asCopy, BrowserStore, importConflict, LIB_KEY, NEARLY_FULL_CHARS, type Library, type LibraryEntry } from "../storage/library";

export type Screen = "start" | "setup" | "work";

export interface Notice {
  kind: "info" | "warning";
  /** "storage": the browser can't save; replaced by the work screen's own warning once a save fails. */
  id?: "storage";
  text: string;
  details?: string[];
}

export interface PendingImport {
  map: IfmMap;
  existing: LibraryEntry;
  notes: string[];
}

/** Remind about Save to file after this long with changes that aren't in a file... */
export const REMIND_AFTER_MS = 15 * 60 * 1000;
/** ...or after this many changes, whichever comes first. */
export const REMIND_AFTER_CHANGES = 25;
/** "Remind me later" waits this long. */
export const SNOOZE_MS = 15 * 60 * 1000;

const DEFAULT_SESSION: Session = { who: "", channel: "Interview" };

function firstStepId(m: IfmMap): string {
  return ordered(m)[0]?.id ?? NOSTEP;
}

/** A map is only worth saving once something has been changed or it came from a file. */
const worthSaving = (m: IfmMap) => m.modifiedAt !== m.createdAt;

export function useAppState(store: BrowserStore) {
  const initial = useMemo(() => store.load(), [store]);
  const [screen, setScreen] = useState<Screen>("start");
  const [map, setMap] = useState<IfmMap | null>(null);
  const [session, setSession] = useState<Session>(initial.currentSession ?? DEFAULT_SESSION);
  const [activeStep, setActiveStep] = useState<string>(NOSTEP);
  const [library, setLibrary] = useState<Library>(initial.library);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string>("");
  const [notice, setNotice] = useState<Notice | null>(
    initial.problems.length
      ? { kind: "warning", text: "Something about the maps saved on this computer needs your attention.", details: initial.problems }
      : !initial.available
        ? { kind: "warning", id: "storage", text: "This browser isn't letting InfoMapper save on this computer (this can happen in private windows). You can still work, but use Save to file to keep your work." }
        : null,
  );
  const [importError, setImportError] = useState("");
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  /** The open map's `modifiedAt` when it was last saved to a file (null: never). */
  const [fileSavedAt, setFileSavedAt] = useState<string | null>(null);
  /** The browser's storage is getting close to its limit. */
  const [nearlyFull, setNearlyFull] = useState(false);
  /** Another tab or window saved a newer copy of the open map. */
  const [conflict, setConflict] = useState<LibraryEntry | null>(null);
  /** For the Save to file reminder: when the open map first had changes not in a file, and how many. */
  const [dirty, setDirty] = useState<{ since: number | null; changes: number }>({ since: null, changes: 0 });
  const [snoozeUntil, setSnoozeUntil] = useState(0);
  const [clock, setClock] = useState(() => Date.now());

  /* ---------- automatic saving ---------- */
  const fileSavedRef = useRef<string | null>(null);
  fileSavedRef.current = fileSavedAt;
  const lastSaved = useRef<{ map: IfmMap | null; session: Session | null }>({ map: null, session: null });
  useEffect(() => {
    if (!map || !worthSaving(map)) return;
    if (lastSaved.current.map === map && lastSaved.current.session === session) return;
    const mapChanged = lastSaved.current.map !== map;
    lastSaved.current = { map, session };
    if (mapChanged && map.modifiedAt !== fileSavedRef.current) {
      const t = Date.now();
      setDirty((d) => ({ since: d.since ?? t, changes: d.changes + 1 }));
    }
    const r = store.save(map, session);
    if (r.ok) {
      setSavedAt(r.savedAt);
      setSaveError("");
      setLibrary((lib) => ({ ...lib, [map.mapId]: { ...lib[map.mapId], map, session, savedAt: r.savedAt } }));
      setNearlyFull(store.usage() > NEARLY_FULL_CHARS);
    } else {
      setSaveError(r.message);
      setNotice((n) => (n?.id === "storage" ? null : n)); // the work screen's banner says it, with a button
    }
  }, [map, session, store]);
  /* ---------- Save to file, and reminding about it ---------- */
  const unsavedToFile = !!map && worthSaving(map) && fileSavedAt !== map.modifiedAt;
  const saveToFile = useCallback((): boolean => {
    if (!map) return false;
    if (!downloadMap(map)) {
      setNotice({ kind: "warning", text: "The browser didn't start the download. Try Save to file again, or check whether downloads are blocked for this site." });
      return false;
    }
    setFileSavedAt(map.modifiedAt);
    setDirty({ since: null, changes: 0 });
    if (worthSaving(map)) store.markFileSaved(map.mapId, map.modifiedAt);
    setLibrary((lib) => (lib[map.mapId] ? { ...lib, [map.mapId]: { ...lib[map.mapId]!, fileSavedAt: map.modifiedAt } } : lib));
    return true;
  }, [map, store]);
  /** Save to file for a map in the "Saved on this computer" list. */
  const saveEntryToFile = useCallback(
    (e: LibraryEntry) => {
      if (!downloadMap(e.map)) return;
      store.markFileSaved(e.map.mapId, e.map.modifiedAt);
      setLibrary((lib) => (lib[e.map.mapId] ? { ...lib, [e.map.mapId]: { ...lib[e.map.mapId]!, fileSavedAt: e.map.modifiedAt } } : lib));
    },
    [store],
  );
  // A slow clock, so a time-based reminder can appear without a click.
  useEffect(() => {
    const t = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const remindToSave =
    unsavedToFile && screen === "work" && clock >= snoozeUntil && dirty.since != null &&
    (clock - dirty.since >= REMIND_AFTER_MS || dirty.changes >= REMIND_AFTER_CHANGES);
  const snoozeReminder = useCallback(() => {
    const t = Date.now();
    setSnoozeUntil(t + SNOOZE_MS);
    setDirty({ since: t, changes: 0 });
  }, []);

  // If saving in the browser is failing, closing the tab really would lose work: ask first.
  useEffect(() => {
    if (!saveError || !map) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveError, map]);

  /* ---------- other tabs, and storage being cleared ---------- */
  const mapRef = useRef(map);
  mapRef.current = map;
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== LIB_KEY && e.key !== null) return;
      const m = mapRef.current;
      if (e.newValue == null) {
        // Cleared (by another tab, or the browser's "clear site data"). Put the open map back.
        if (m && worthSaving(m)) {
          lastSaved.current = { map: null, session: null };
          setMap({ ...m });
        }
        setLibrary(store.load().library);
        setNotice({ kind: "warning", text: "The maps saved in this browser were cleared outside InfoMapper. The map you have open was saved again, but other maps may be gone. Use Save to file to keep copies." });
        return;
      }
      const lib = store.load().library;
      setLibrary(lib);
      const theirs = m ? lib[m.mapId] : undefined;
      if (m && theirs && theirs.map.modifiedAt > m.modifiedAt) setConflict(theirs);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [store]);


  /* ---------- opening maps ---------- */
  const open = useCallback((m: IfmMap, next: Screen, opts: { savedAt?: number | null; session?: Session | null; fileSavedAt?: string | null } = {}) => {
    setMap(m);
    setFileSavedAt(opts.fileSavedAt ?? null);
    setConflict(null);
    setDirty({ since: null, changes: 0 });
    setSnoozeUntil(0);
    setScreen(next);
    setActiveStep(next === "setup" ? (ordered(m)[0]?.id ?? NOSTEP) : firstStepId(m));
    setSavedAt(opts.savedAt ?? null);
    setSaveError("");
    setImportError("");
    if (opts.session) setSession(opts.session);
  }, []);

  const startBlank = useCallback(() => open(emptyMap(""), "setup"), [open]);
  const startTemplate = useCallback((t: Template) => open(mapFromSteps(t.steps), "setup"), [open]);
  const openSample = useCallback(() => open(sampleMap(), "work"), [open]);
  const openSaved = useCallback(
    (id: string) => {
      const e = library[id];
      if (e) open(e.map, "work", { savedAt: e.savedAt, session: e.session, fileSavedAt: e.fileSavedAt ?? null });
    },
    [library, open],
  );
  const deleteSaved = useCallback(
    (id: string) => {
      const r = store.remove(id);
      if (!r.ok) {
        setNotice({ kind: "warning", text: r.message });
        return;
      }
      setLibrary((lib) => {
        const next = { ...lib };
        delete next[id];
        return next;
      });
    },
    [store],
  );

  /* ---------- importing files ---------- */
  const finishImport = useCallback(
    (m: IfmMap, notes: string[]) => {
      // Mark it changed now so it is saved on this computer straight away.
      const t = Date.now();
      const created = Date.parse(m.createdAt);
      const ready = { ...m, modifiedAt: new Date(t).toISOString(), createdAt: created >= t ? new Date(t - 1).toISOString() : m.createdAt };
      open(ready, "work");
      setPendingImport(null);
      setNotice(notes.length ? { kind: "info", text: "The file opened. A few things were adjusted on the way in:", details: notes } : null);
    },
    [open],
  );

  const importText = useCallback(
    (text: string) => {
      const r = readMapText(text);
      if (!r.ok) {
        setImportError(r.error);
        return;
      }
      setImportError("");
      const notes = [...r.warnings];
      if (r.upgradedFrom) notes.unshift(`It was saved by an earlier version (format ${r.upgradedFrom}). It will be saved in the current format from now on.`);
      const existing = importConflict(library, r.map);
      if (existing) setPendingImport({ map: r.map, existing, notes });
      else finishImport(r.map, notes);
    },
    [library, finishImport],
  );

  const resolveImport = useCallback(
    (choice: "replace" | "copy" | "cancel") => {
      if (!pendingImport) return;
      if (choice === "cancel") setPendingImport(null);
      else if (choice === "replace") finishImport(pendingImport.map, pendingImport.notes);
      else finishImport(asCopy(pendingImport.map), pendingImport.notes);
    },
    [pendingImport, finishImport],
  );

  /** Another tab saved a newer copy: take it, or keep this one (saving it over the other). */
  const resolveConflict = useCallback(
    (choice: "theirs" | "mine") => {
      if (!conflict) return;
      if (choice === "theirs") {
        const keepStep = activeStep;
        open(conflict.map, "work", { savedAt: conflict.savedAt, session: conflict.session, fileSavedAt: conflict.fileSavedAt ?? null });
        setActiveStep(keepStep);
      } else if (map) {
        // Stamp it newer, so it is saved again and wins.
        setMap(updateMap(map, () => {}));
      }
      setConflict(null);
    },
    [conflict, activeStep, open, map],
  );

  /* ---------- editing ---------- */
  const change = useCallback((fn: (m: IfmMap) => void) => {
    setMap((m) => (m ? updateMap(m, fn) : m));
  }, []);

  /** Leave setup for the workspace. Returns an error to show, or "" on success. */
  const startCapturing = useCallback(
    (typedStep: string): string => {
      if (!map) return "";
      const extra = clean(typedStep);
      if (!map.steps.length && !extra) return "Add at least one step first.";
      const next = updateMap(map, (m) => {
        if (extra) addStep(m, extra);
        if (!clean(m.title)) m.title = "Untitled map";
      });
      setMap(next);
      setActiveStep(firstStepId(next));
      setScreen("work");
      return "";
    },
    [map],
  );

  const toStart = useCallback(() => {
    setScreen("start");
    setPendingImport(null);
    setImportError("");
    setLibrary(store.load().library);
  }, [store]);

  return {
    screen, map, session, activeStep, library, savedAt, saveError, notice, importError, pendingImport,
    unsavedToFile, remindToSave, nearlyFull, conflict,
    setSession, setActiveStep, setNotice, saveToFile, saveEntryToFile, snoozeReminder, resolveConflict,
    startBlank, startTemplate, openSample, openSaved, deleteSaved, importText, resolveImport,
    change, startCapturing, toStart,
  };
}

export type AppState = ReturnType<typeof useAppState>;
