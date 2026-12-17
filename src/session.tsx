import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type { Course } from "@lockin/core";
import {
  gateway,
  shellKind,
  type Pending,
  type Usage,
} from "./data/gateway.ts";
import { diffGrades, type GradeChange } from "./model/academic.ts";
import {
  loadPreferences,
  normalizePreferences,
  savePreferences,
  type Preferences,
} from "./model/preferences.ts";
import { sampleCourses } from "./model/preview.ts";
import { courseUpsert } from "./model/save.ts";
import { applyAppearance } from "./model/theme.ts";

export type Attachment = {
  id: string;
  name: string;
  text: string;
  courseId: string | null;
};

export type TutorContext = {
  course?: string;
  assignment?: string;
  files: string[];
};

export type TutorMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: number;
  unfinished?: boolean;
  streaming?: boolean;
  context?: TutorContext;
};

export type Thread = {
  id: string;
  courseId: string | null;
  title: string;
  messages: TutorMessage[];
};

export type Flashcard = {
  id: string;
  courseId: string | null;
  front: string;
  back: string;
};

export type TutorSeed = {
  courseId: string | null;
  text: string;
  attachmentIds: string[];
};

type SessionValue = {
  shell: "desktop" | "browser";
  phase: "loading" | "ready" | "error";
  loadError: string | null;
  reload: () => void;
  saved: Course[];
  courses: Course[];
  prefs: Preferences;
  updatePrefs: (
    patch: Partial<Preferences> | ((prefs: Preferences) => Preferences),
  ) => void;
  changes: GradeChange[];
  usage: Usage | null;
  pending: Pending[];
  refreshUsage: () => Promise<void>;
  threads: Thread[];
  setThreads: Dispatch<SetStateAction<Thread[]>>;
  cards: Flashcard[];
  setCards: Dispatch<SetStateAction<Flashcard[]>>;
  attachments: Attachment[];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  tutorSeed: TutorSeed | null;
  seedTutor: (seed: TutorSeed) => void;
  clearTutorSeed: () => void;
  forgetSession: () => void;
  recordCourse: (
    course: Course,
  ) => Promise<{ ok: true } | { ok: false; code: string }>;
  removeCourse: (id: string) => ReturnType<typeof gateway.removeCourse>;
  saveConfirmed: (
    courses: readonly Course[],
  ) => Promise<{ ok: true } | { ok: false; code: string }>;
  credential: typeof gateway.credential;
  storeKey: typeof gateway.storeKey;
  readSettings: typeof gateway.readSettings;
  writeSettings: typeof gateway.writeSettings;
  release: typeof gateway.release;
  ask: typeof gateway.ask;
};

const Session = createContext<SessionValue | null>(null);

export function uid() {
  return (
    crypto.randomUUID?.() ??
    `id-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const shell = shellKind();
  const [prefs, setPrefs] = useState<Preferences>(() => loadPreferences());
  const [phase, setPhase] = useState<"loading" | "ready" | "error">(
    shell === "browser" ? "ready" : "loading",
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Course[]>([]);
  const [nonce, setNonce] = useState(0);
  const [changes, setChanges] = useState<GradeChange[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [tutorSeed, setTutorSeed] = useState<TutorSeed | null>(null);
  const previous = useRef<Course[] | null>(null);
  const remember = useRef(false);
  remember.current = prefs.rememberGrades;

  const updatePrefs = useCallback(
    (patch: Partial<Preferences> | ((current: Preferences) => Preferences)) => {
      setPrefs((current) => {
        const next = normalizePreferences(
          typeof patch === "function"
            ? patch(current)
            : { ...current, ...patch },
        );
        savePreferences(next);
        applyAppearance(next);
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    applyAppearance(prefs);
  }, [prefs]);

  useEffect(() => {
    if (shell !== "desktop") return;
    let live = true;
    gateway.loadCourses().then((result) => {
      if (!live) return;
      if (result.ok) {
        setSaved(result.value);
        setPhase("ready");
        setLoadError(null);
      } else {
        setLoadError(result.code);
        setPhase("error");
      }
    });
    return () => {
      live = false;
    };
  }, [shell, nonce]);

  useEffect(() => {
    if (phase !== "ready") return;
    const prior = previous.current;
    previous.current = saved;
    if (!prior) return;
    const next = diffGrades(prior, saved);
    if (!next.length) return;
    setChanges((current) => [...next, ...current].slice(0, 20));
    if (!remember.current) return;
    const stamped = next.map((change) => ({
      ...change,
      at: new Date().toISOString(),
    }));
    setPrefs((current) => {
      const updated = normalizePreferences({
        ...current,
        rememberGrades: true,
        gradeObservations: [...stamped, ...current.gradeObservations].slice(
          0,
          40,
        ),
      });
      savePreferences(updated);
      return updated;
    });
  }, [saved, phase]);

  const refreshUsage = useCallback(async () => {
    if (shell !== "desktop") return;
    const [nextUsage, nextPending] = await Promise.all([
      gateway.readUsage(),
      gateway.readPending(),
    ]);
    if (nextUsage.ok) setUsage(nextUsage.value);
    if (nextPending.ok) setPending(nextPending.value);
  }, [shell]);

  useEffect(() => {
    void refreshUsage();
  }, [refreshUsage, saved]);

  const sample = useMemo(
    () => (prefs.desk === "sample" ? sampleCourses(Date.now()) : []),
    [prefs.desk],
  );

  const reconcile = useCallback(async (updates: readonly Course[]) => {
    const listed = await gateway.loadCourses();
    if (listed.ok) {
      setSaved(listed.value);
      return;
    }
    setSaved((current) => {
      const ids = new Set(updates.map((course) => course.id));
      return [...current.filter((course) => !ids.has(course.id)), ...updates];
    });
  }, []);

  const recordCourse = useCallback(
    async (course: Course) => {
      if (prefs.desk === "sample")
        return { ok: false as const, code: "SAMPLE_DESK" };
      const result = await gateway.saveCourses(courseUpsert(course));
      if (result.ok) await reconcile([course]);
      return result.ok ? { ok: true as const } : result;
    },
    [prefs.desk, reconcile],
  );

  const value: SessionValue = {
    shell,
    phase,
    loadError,
    reload: () => setNonce((current) => current + 1),
    saved,
    courses: prefs.desk === "sample" ? sample : saved,
    prefs,
    updatePrefs,
    changes,
    usage,
    pending,
    refreshUsage,
    threads,
    setThreads,
    cards,
    setCards,
    attachments,
    setAttachments,
    tutorSeed,
    seedTutor: setTutorSeed,
    clearTutorSeed: () => setTutorSeed(null),
    forgetSession: () => {
      setThreads([]);
      setCards([]);
      setAttachments([]);
      setTutorSeed(null);
    },
    recordCourse,
    removeCourse: async (id) => {
      if (prefs.desk === "sample") return { ok: false, code: "SAMPLE_DESK" };
      const result = await gateway.removeCourse(id);
      if (result.ok && result.value) {
        setSaved((current) => current.filter((course) => course.id !== id));
      }
      return result;
    },
    saveConfirmed: async (courses) => {
      const result = await gateway.saveCourses(courses);
      if (result.ok) await reconcile(courses);
      return result.ok ? { ok: true as const } : result;
    },
    credential: gateway.credential,
    storeKey: gateway.storeKey,
    readSettings: gateway.readSettings,
    writeSettings: gateway.writeSettings,
    release: async (id) => {
      const result = await gateway.release(id);
      await refreshUsage();
      return result;
    },
    ask: async (request) => {
      const result = await gateway.ask(request);
      await refreshUsage();
      return result;
    },
  };

  return <Session.Provider value={value}>{children}</Session.Provider>;
}

export function useSession() {
  const value = useContext(Session);
  if (!value) throw Error("LockIn session is unavailable");
  return value;
}
