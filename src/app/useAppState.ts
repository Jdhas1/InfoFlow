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
import { asCopy, BrowserStore, importConflict, type Library, type LibraryEntry } from "../storage/library";

export type Screen = "start" | "setup" | "work";

export interface Notice {
  kind: "info" | "warning";
  text: string;
  details?: string[];
}

export interface PendingImport {
  map: IfmMap;
  existing: LibraryEntry;
  notes: string[];
}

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
        ? { kind: "warning", text: "This browser isn't letting InfoFlow save on this computer (this can happen in private windows). You can still work, but use Save to file to keep your work." }
        : null,
  );
  const [importError, setImportError] = useState("");
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);

  /* ---------- automatic saving ---------- */
  const lastSaved = useRef<{ map: IfmMap | null; session: Session | null }>({ map: null, session: null });
  useEffect(() => {
    if (!map || !worthSaving(map)) return;
    if (lastSaved.current.map === map && lastSaved.current.session === session) return;
    lastSaved.current = { map, session };
    const r = store.save(map, session);
    if (r.ok) {
      setSavedAt(r.savedAt);
      setSaveError("");
      setLibrary((lib) => ({ ...lib, [map.mapId]: { map, session, savedAt: r.savedAt } }));
    } else {
      setSaveError(r.message);
    }
  }, [map, session, store]);

  /* ---------- opening maps ---------- */
  const open = useCallback((m: IfmMap, next: Screen, opts: { savedAt?: number | null; session?: Session | null } = {}) => {
    setMap(m);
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
      if (e) open(e.map, "work", { savedAt: e.savedAt, session: e.session });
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
    setSession, setActiveStep, setNotice,
    startBlank, startTemplate, openSample, openSaved, deleteSaved, importText, resolveImport,
    change, startCapturing, toStart,
  };
}

export type AppState = ReturnType<typeof useAppState>;
