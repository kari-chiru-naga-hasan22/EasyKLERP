import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { CommandPalette } from "@/components/CommandPalette";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { PageSkeleton } from "@/components/PageSkeleton";
import { TopBanner } from "@/components/TopBanner";
import { Button, buttonClass, Empty, Notice, Panel } from "@/components/ui";
import { useErpHealth } from "@/context/ErpHealthContext";
import { usePrivacy } from "@/context/PrivacyContext";
import { useIstToday } from "@/hooks/useIstToday";
import { resolveCalendarConfig } from "@/lib/academicCalendar";
import { api, ApiError, clearInFlightApiGets } from "@/lib/api";
import {
  computeAndPersistAttendanceDiff,
  dismissAttendanceDiff,
  getDemoSampleDiff,
  getDiffScopeKey,
  type AttendanceDiffRecord,
} from "@/lib/attendanceDiff";
import {
  canOpenWithSavedData,
  cleanLegacyCache,
  clearAllCache,
  dataStore,
  formatRelativeTime,
  getCrtCacheTtlMs,
  isCacheFresh,
  LAST_UID_KEY,
  readCache,
  setActiveCacheUser,
  setSessionEnded,
  writeCache,
} from "@/lib/cache";
import { downloadTimetableIcs } from "@/lib/icsExport";
import { lazyPage } from "@/lib/lazyPage";
import {
  COMPANION_MODULES,
  fetchModuleData,
  isCompleteAnswer,
  isTermModule,
  moduleCacheKey,
  moduleTtl,
  NO_TERM,
  sameTerm,
  TERM_MODULES,
  type ModuleId,
  type Term,
} from "@/lib/modules";
import { getTodaySchedule } from "@/lib/periodTimings";
import {
  clearInFlight,
  dedupInFlight,
  fetchModule,
  StaleSessionError,
} from "@/lib/queryManager";
import { detectCrtSchedule, isCrtDay, readManualCrtCluster } from "@/lib/crtSchedule";
import { withTimetableSubjects } from "@/lib/registeredSubjects";
import { setActiveAvatarScope } from "@/lib/anilistAvatars";
import { sendTelemetryBeacon, type TelemetryMode } from "@/lib/telemetry";
import { telegram, telegramSnapshot, type TelegramSnapshot } from "@/lib/telegram";
import { getPreviousTerm } from "@/lib/terms";
import {
  applyStudioAccent,
  getSavedStudioAccent,
  getSavedTheme,
  saveTheme,
  type ThemeMode,
  LOOKS,
  saveStudioAccent,
  STUDIO_ACCENTS,
  type Look,
  type StudioAccentId,
} from "@/lib/themes";
import { copyToClipboard, formatTodayTimetableWhatsApp } from "@/lib/whatsappCopy";
import type {
  AttendanceSubject,
  BootstrapResponse,
  CgpaResponse,
  CounsellingResponse,
  CourseItem,
  CoursesResponse,
  CrtAttendanceResponse,
  ExamsResponse,
  FeeCatalogResponse,
  FeedbackPendingResponse,
  FeesResponse,
  HallticketResponse,
  LibraryResponse,
  NavRoute,
  ProfileResponse,
  TcbrMode,
  TermOptionsBundle,
  TimetableResponse,
  TodayAttendanceStatusResponse,
} from "@/lib/types";
import { LoginPage } from "@/pages/LoginPage";

const AttendancePage = lazyPage(() => import("@/pages/AttendancePage").then((m) => m.AttendancePage));
const CgpaPage = lazyPage(() => import("@/pages/CgpaPage").then((m) => m.CgpaPage));
const CounsellingPage = lazyPage(() =>
  import("@/pages/CounsellingPage").then((m) => m.CounsellingPage)
);
const CoursesPage = lazyPage(() => import("@/pages/CoursesPage").then((m) => m.CoursesPage));
const DashboardPage = lazyPage(() => import("@/pages/DashboardPage").then((m) => m.DashboardPage));
const ExamsPage = lazyPage(() => import("@/pages/ExamsPage").then((m) => m.ExamsPage));
const FeesPage = lazyPage(() => import("@/pages/FeesPage").then((m) => m.FeesPage));
const HallticketPage = lazyPage(() => import("@/pages/HallticketPage").then((m) => m.HallticketPage));
const LibraryPage = lazyPage(() => import("@/pages/LibraryPage").then((m) => m.LibraryPage));
const FeedbackPage = lazyPage(() => import("@/pages/FeedbackPage").then((m) => m.FeedbackPage));
const ProfilePage = lazyPage(() => import("@/pages/ProfilePage").then((m) => m.ProfilePage));
const TimetablePage = lazyPage(() => import("@/pages/TimetablePage").then((m) => m.TimetablePage));
const KlWrappedModal = lazyPage(() =>
  import("@/components/KlWrappedModal").then((m) => m.KlWrappedModal)
);
const TelegramAlertsModal = lazyPage(() =>
  import("@/components/TelegramAlertsModal").then((m) => m.TelegramAlertsModal)
);
const FreeSlotMatcherModal = lazyPage(() =>
  import("@/components/FreeSlotMatcherModal").then((m) => m.FreeSlotMatcherModal)
);

const PAGES: Record<NavRoute, { preload: () => void }> = {
  dashboard: DashboardPage,
  attendance: AttendancePage,
  courses: CoursesPage,
  exams: ExamsPage,
  fees: FeesPage,
  library: LibraryPage,
  profile: ProfilePage,
  timetable: TimetablePage,
  cgpa: CgpaPage,
  counselling: CounsellingPage,
  hallticket: HallticketPage,
  feedback: FeedbackPage,
};

// Heavy tabs load strictly on demand when clicked (zero post-login warmup storm on Render single worker)
const WARMUP_MODULES: ModuleId[] = [];

const NO_TERM_OPTIONS: TermOptionsBundle = { academic_years: [], semesters: [] };
const NO_COURSES: CourseItem[] = [];
const NOTHING_LOADING = {
  cgpa: false,
  fees: false,
  exams: false,
  courses: false,
  attendance: false,
  timetable: false,
  counselling: false,
};

export const App: React.FC = () => {
  const [authenticated, setAuthenticated] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionNonce, setSessionNonce] = useState<number>(() => Date.now());
  const [route, setRoute] = useState<NavRoute>("dashboard");

  /** The term on screen. Empty until the ERP has said which terms exist. */
  const [term, setTerm] = useState<Term>(NO_TERM);
  const { yearId, semId } = term;
  /** The student's current term, as detected by the server. */
  const [activeTerm, setActiveTerm] = useState<Term>(NO_TERM);
  const [studyYear, setStudyYear] = useState(0);
  const [termOptions, setTermOptions] = useState<TermOptionsBundle>(NO_TERM_OPTIONS);
  const [regularity, setRegularity] = useState("Regular");
  const [tcbrMode, setTcbrMode] = useState<TcbrMode>("official");

  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<AttendanceSubject[]>([]);
  const [timetable, setTimetable] = useState<TimetableResponse | null>(null);
  const [courses, setCourses] = useState<CoursesResponse | null>(null);
  const [exams, setExams] = useState<ExamsResponse | null>(null);
  const [fees, setFees] = useState<FeesResponse | null>(null);
  const [feeCatalog, setFeeCatalog] = useState<FeeCatalogResponse | null>(null);
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [cgpa, setCgpa] = useState<CgpaResponse | null>(null);
  const [counselling, setCounselling] = useState<CounsellingResponse | null>(null);
  const [hallticket, setHallticket] = useState<HallticketResponse | null>(null);
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [feedbackPending, setFeedbackPending] = useState<FeedbackPendingResponse | null>(null);
  const [crtAttendance, setCrtAttendance] = useState<CrtAttendanceResponse | null>(null);
  const [hasCrtMenu, setHasCrtMenu] = useState<boolean>(false);
  const [crtAttendancePath, setCrtAttendancePath] = useState<string>("");

  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [moduleLoading, setModuleLoading] = useState(false);
  const [loadingModules, setLoadingModules] = useState(NOTHING_LOADING);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [moduleError, setModuleError] = useState<{ message: string; isStaleData: boolean } | null>(null);

  // Answers arrive late and out of order, so they are checked against what is on screen now
  const termRef = useRef<Term>(NO_TERM);
  const activeTermRef = useRef<Term>(NO_TERM);
  const routeRef = useRef<NavRoute>("dashboard");
  const regularityRef = useRef("Regular");
  const loadTokenRef = useRef(0);
  const companionTokensRef = useRef<Partial<Record<ModuleId, number>>>({});
  const bootedSessionRef = useRef<string | null>(null);
  const appliedBootstrapRef = useRef<BootstrapResponse | null>(null);

  const [theme, setTheme] = useState<ThemeMode>(getSavedTheme);
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    saveTheme(next);
    setTheme(next);
  };
  const [accentId, setAccentId] = useState<StudioAccentId>(() => getSavedStudioAccent());
  // Keep the chosen colour active in both light and dark modes.
  const look: Look = accentId;
  const paletteId = accentId;
  const chooseLook = (next: Look) => {
    saveStudioAccent(next);
    setAccentId(next);
  };
  const [cmdOpen, setCmdOpen] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [freeSlotsOpen, setFreeSlotsOpen] = useState(false);
  const [telegramOpen, setTelegramOpen] = useState(false);
  const [telegramReady, setTelegramReady] = useState(false);
  const [telegramData, setTelegramData] = useState<TelegramSnapshot | null>(null);
  const telegramStatusCacheRef = useRef<{ configured: boolean; connected: boolean; fetchedAt: number } | null>(null);
  const [examModeOverride, setExamModeOverride] = useState<boolean | null>(null);
  const [attendanceDiff, setAttendanceDiff] = useState<AttendanceDiffRecord | null>(null);
  const [demoDiffDismissed, setDemoDiffDismissed] = useState(false);
  const [todayStatus, setTodayStatus] = useState<TodayAttendanceStatusResponse | null>(null);
  const [checkingTodayStatus, setCheckingTodayStatus] = useState(false);
  const todayStatusCacheRef = useRef<{ key: string; fetchedAt: number; data: TodayAttendanceStatusResponse } | null>(null);
  const { togglePrivacyBlur } = usePrivacy();
  const { slowPending, lastError, setRetryHandler } = useErpHealth();
  const todayIso = useIstToday();

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    applyStudioAccent(paletteId, theme);
  }, [theme, paletteId]);

  useEffect(() => {
    if (checkingAuth) return;
    const mode: TelemetryMode = !authenticated ? "guest" : demoMode ? "demo" : "student";
    const activeView = !authenticated ? "login" : route;
    sendTelemetryBeacon(activeView, { mode });
  }, [checkingAuth, authenticated, demoMode, route]);

  const activeUid = (bootstrap?.profile_summary?.university_id || "").trim();

  useEffect(() => {
    if (!authenticated) {
      setActiveAvatarScope("");
    } else if (demoMode) {
      setActiveAvatarScope("demo");
    } else if (activeUid) {
      setActiveAvatarScope(`live:${activeUid}`);
    } else {
      setActiveAvatarScope("");
    }
  }, [authenticated, demoMode, activeUid]);
  const yearLabel =
    termOptions.academic_years.find((y) => y.id === yearId)?.label ||
    bootstrap?.defaults?.academic_year_label ||
    "";
  const semLabel =
    termOptions.semesters.find((s) => s.id === semId)?.label ||
    bootstrap?.defaults?.semester_label ||
    "";
  const prevTerm = getPreviousTerm(termOptions, yearId, semId);
  const isActiveTerm = sameTerm(term, activeTerm);

  // "Today" is worked out here in Indian time; the server's answer may be from yesterday
  const shownTimetable = useMemo<TimetableResponse | null>(() => {
    if (!timetable) return null;
    const { dayKey, slots } = getTodaySchedule(timetable.weekly);
    return { ...timetable, weekly: timetable.weekly || {}, today_day: dayKey, today: slots };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timetable, todayIso]);

  const shownSubjects = useMemo(
    () => withTimetableSubjects(subjects, timetable?.weekly),
    [subjects, timetable]
  );

  // Read again on every page change, because the student can edit the dates on the attendance page
  const calendar = useMemo(
    () => resolveCalendarConfig(bootstrap?.defaults, yearLabel, semLabel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bootstrap, yearLabel, semLabel, route]
  );

  const diffScopeKey = getDiffScopeKey(
    demoMode ? "demo" : `live:${activeUid}`,
    yearId,
    semId,
    tcbrMode
  );

  const fetchTodayStatus = useCallback(
    async (force = false) => {
      if (!authenticated || !isActiveTerm || subjects.length === 0 || !timetable) return;
      const { slots } = getTodaySchedule(timetable.weekly);
      if (slots.length === 0) return;

      const compMap = new Map<string, { key: string; register_url: string }>();
      for (const slot of slots) {
        const ltps = (
          slot.ltps ||
          slot.label.match(/\(([LTPS])\)/i)?.[1] ||
          "L"
        ).toUpperCase();
        const code = slot.course_code.trim().toUpperCase();
        const key = `${code}:${ltps}`;
        if (compMap.has(key)) continue;
        const subj = subjects.find((s) => s.course_code.trim().toUpperCase() === code);
        const comp = subj?.components.find((c) => c.ltps.trim().toUpperCase() === ltps);
        if (comp?.register_url || demoMode) {
          compMap.set(key, { key, register_url: comp?.register_url || "" });
        }
      }

      const comps = Array.from(compMap.values());
      if (comps.length === 0 && !demoMode) return;

      const cacheKey = `${demoMode ? "demo" : `live:${activeUid}`}:${yearId}:${semId}:${todayIso}`;
      const cached = todayStatusCacheRef.current;
      if (!force && cached && cached.key === cacheKey && Date.now() - cached.fetchedAt < 2 * 60 * 1000) {
        setTodayStatus(cached.data);
        return;
      }

      setCheckingTodayStatus(true);
      try {
        const res = await dedupInFlight(
          `today:${cacheKey}`,
          () => api.attendanceTodayStatus(demoMode, todayIso, comps),
          force
        );
        todayStatusCacheRef.current = { key: cacheKey, fetchedAt: Date.now(), data: res };
        if (sameTerm(termRef.current, { yearId, semId })) setTodayStatus(res);
      } catch {
        // Non-blocking background check
      } finally {
        setCheckingTodayStatus(false);
      }
    },
    [authenticated, demoMode, activeUid, subjects, timetable, yearId, semId, isActiveTerm, todayIso]
  );

  useEffect(() => {
    void fetchTodayStatus(false);
  }, [fetchTodayStatus]);

  useEffect(() => {
    if (!authenticated || subjects.length === 0) {
      setAttendanceDiff(null);
      return;
    }
    if (demoMode) {
      setAttendanceDiff(demoDiffDismissed ? null : getDemoSampleDiff());
      return;
    }
    setAttendanceDiff(computeAndPersistAttendanceDiff(diffScopeKey, subjects, tcbrMode));
  }, [authenticated, demoMode, demoDiffDismissed, subjects, tcbrMode, diffScopeKey]);

  const handleDismissDiff = () => {
    if (demoMode) setDemoDiffDismissed(true);
    else dismissAttendanceDiff(diffScopeKey);
    setAttendanceDiff(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (authenticated) {
          setCmdOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authenticated]);

  // The evening message is made from the newest complete data
  useEffect(() => {
    if (!authenticated || demoMode) {
      setTelegramReady(false);
      return;
    }
    let cancelled = false;
    const cached = telegramStatusCacheRef.current;
    const isFresh = cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000;
    if (isFresh) {
      setTelegramReady(cached.configured);
      if (cached.connected && telegramData) {
        telegram.sync(telegramData).catch(() => {});
      }
      return;
    }
    dedupInFlight("telegram:status", () => telegram.status())
      .then((status) => {
        telegramStatusCacheRef.current = {
          configured: status.configured,
          connected: status.connected,
          fetchedAt: Date.now(),
        };
        if (!cancelled) setTelegramReady(status.configured);
        if (status.connected && telegramData) return telegram.sync(telegramData);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authenticated, demoMode, telegramData]);

  const ensureFeeCatalog = useCallback(() => {
    if (!authenticated || feeCatalog || catalogLoading) return;
    setCatalogLoading(true);
    void api
      .feeCatalog(demoMode)
      .then((res) => setFeeCatalog(res))
      .catch(() => {})
      .finally(() => setCatalogLoading(false));
  }, [authenticated, feeCatalog, catalogLoading, demoMode]);

  const showTerm = useCallback((next: Term) => {
    termRef.current = next;
    setTerm(next);
  }, []);

  const applyModuleData = useCallback((mod: ModuleId, data: any) => {
    if (!data) return;
    switch (mod) {
      case "attendance":
        setSubjects(data.subjects || []);
        if (typeof data.has_crt_menu === "boolean") setHasCrtMenu(data.has_crt_menu);
        if (data.crt_attendance_path) setCrtAttendancePath(data.crt_attendance_path);
        break;
      case "courses":
        setCourses(data);
        break;
      case "exams":
        setExams(data);
        break;
      case "fees":
        setFees(data);
        break;
      case "profile":
        setProfile(data);
        break;
      case "timetable":
        setTimetable(data);
        break;
      case "cgpa":
        setCgpa(data);
        break;
      case "counselling":
        setCounselling(data);
        break;
      case "hallticket":
        setHallticket(data);
        break;
      case "library":
        setLibrary(data);
        break;
      case "feedback":
        setFeedbackPending(data);
        break;
    }
  }, []);

  /** Clears everything that belongs to one term, so numbers of two terms never mix. */
  const clearTermData = useCallback(() => {
    setSubjects([]);
    setTimetable(null);
    setCourses(null);
    setExams(null);
    setHallticket(null);
    setTodayStatus(null);
    setAttendanceDiff(null);
  }, []);

  const clearStudentData = useCallback(() => {
    clearTermData();
    setFees(null);
    setProfile(null);
    setCgpa(null);
    setCounselling(null);
    setLibrary(null);
    setFeedbackPending(null);
    setCrtAttendance(null);
    setHasCrtMenu(false);
    setCrtAttendancePath("");
  }, [clearTermData]);

  const showSavedData = useCallback(
    (mods: ModuleId[], isDemo: boolean) => {
      for (const mod of mods) {
        const saved = readCache(
          moduleCacheKey(mod, isDemo, termRef.current, regularityRef.current)
        );
        if (saved) applyModuleData(mod, saved.data);
      }
    },
    [applyModuleData]
  );

  /** Forgets the current session: nothing on screen, and running requests are ignored. */
  const resetSession = useCallback(() => {
    clearInFlight();
    clearInFlightApiGets();
    telegramStatusCacheRef.current = null;
    loadTokenRef.current += 1;
    companionTokensRef.current = {};
    bootedSessionRef.current = null;
    appliedBootstrapRef.current = null;
    todayStatusCacheRef.current = null;
    activeTermRef.current = NO_TERM;
    regularityRef.current = "Regular";
    clearStudentData();
    showTerm(NO_TERM);
    setActiveTerm(NO_TERM);
    setTermOptions(NO_TERM_OPTIONS);
    setStudyYear(0);
    setRegularity("Regular");
    setBootstrap(null);
    setFallbackNotice(null);
    setFeeCatalog(null);
    setLastSynced(null);
    setModuleError(null);
    setModuleLoading(false);
    setRefreshing(false);
    setLoadingModules(NOTHING_LOADING);
    setExamModeOverride(null);
    setDemoDiffDismissed(false);
    setWrappedOpen(false);
    setFreeSlotsOpen(false);
    setTelegramOpen(false);
    setTelegramData(null);
    setCmdOpen(false);
    setSessionNonce(Date.now());
  }, [clearStudentData, showTerm]);

  const handleUnauthorized = useCallback(() => {
    resetSession();
    setSessionEnded(true);
    setSessionExpired(true);
    setAuthenticated(false);
    setDemoMode(false);
  }, [resetSession]);

  const applyBootstrapResponse = useCallback(
    (data: BootstrapResponse, savedAt: string, isDemo: boolean, isFresh: boolean) => {
      if (appliedBootstrapRef.current === data) return;
      appliedBootstrapRef.current = data;

      const uid = (data.profile_summary?.university_id || "").trim();
      if (!isDemo && uid) {
        try {
          const prevUid = (dataStore().getItem(LAST_UID_KEY) || "").trim();
          if (prevUid && prevUid !== uid) {
            clearAllCache();
            clearStudentData();
            setSessionNonce(Date.now());
          }
          dataStore().setItem(LAST_UID_KEY, uid);
        } catch {
          // Ignore storage errors
        }
        setActiveCacheUser(uid);
      }

      const defaultTerm: Term = {
        yearId: data.defaults.academic_year_id,
        semId: data.defaults.semester_id,
      };
      // A term the student picked while this was loading stays selected
      const picked =
        Boolean(termRef.current.yearId) && !sameTerm(termRef.current, activeTermRef.current);
      const showDefaultTerm = !picked || sameTerm(termRef.current, defaultTerm);

      setBootstrap(data);
      setStudyYear(Number(data.defaults.study_year) || 0);
      if (data.options?.academic_years?.length) setTermOptions(data.options);
      activeTermRef.current = defaultTerm;
      setActiveTerm(defaultTerm);

      if (isFresh) {
        writeCache(moduleCacheKey("attendance", isDemo, defaultTerm), data.attendance);
        writeCache(moduleCacheKey("timetable", isDemo, defaultTerm), data.timetable);
      }
      if (isFresh && !isDemo && !data.partial) {
        const { academic_year_label, semester_label } = data.defaults;
        setTelegramData(
          telegramSnapshot(data, resolveCalendarConfig(data.defaults, academic_year_label, semester_label))
        );
      }

      if (showDefaultTerm) {
        if (!sameTerm(termRef.current, defaultTerm)) {
          clearTermData();
          showTerm(defaultTerm);
        }
        setFallbackNotice(data.fallback_notice || null);
        showSavedData(["courses", "exams", "hallticket", "cgpa", "fees", "counselling"], isDemo);
        setSubjects(data.attendance?.subjects || []);
        if (typeof data.attendance?.has_crt_menu === "boolean") {
          setHasCrtMenu(data.attendance.has_crt_menu);
        }
        if (data.attendance?.crt_attendance_path) {
          setCrtAttendancePath(data.attendance.crt_attendance_path);
        }
        setTimetable({ ...data.timetable, synced_at: data.synced_at || savedAt });
        setLastSynced(data.synced_at || savedAt);
      }
    },
    [clearStudentData, clearTermData, showSavedData, showTerm]
  );

  // Start: a student who stays signed in sees the saved data at once while it is brought up to date
  useEffect(() => {
    cleanLegacyCache();
    const saved = readCache<BootstrapResponse>("live:bootstrap");
    if (saved && canOpenWithSavedData()) {
      applyBootstrapResponse(saved.data, saved.savedAt, false, false);
      setAuthenticated(true);
      setCheckingAuth(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const st = await api.status();
        if (st.authenticated) setSessionEnded(false);
        if (!cancelled && st.authenticated) setAuthenticated(true);
      } catch {
        // The server cannot be reached: open with the saved data instead of the sign-in page
        if (!cancelled && saved) setAuthenticated(true);
      } finally {
        if (!cancelled) setCheckingAuth(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyBootstrapResponse]);

  /** Loads the student's terms, current attendance and timetable. Throws when that fails. */
  const loadBootstrap = useCallback(
    async (isDemo: boolean, force = false) => {
      const cacheKey = isDemo ? "demo:bootstrap" : "live:bootstrap";
      try {
        const fresh = await dedupInFlight(
          cacheKey,
          () => api.bootstrap(isDemo, "", "", false, force),
          force
        );
        const isNew = appliedBootstrapRef.current !== fresh;
        applyBootstrapResponse(fresh, new Date().toISOString(), isDemo, true);
        // Saved after applying, because applying sets which student the cache belongs to
        if (isNew && !fresh.partial) writeCache(cacheKey, fresh);
      } catch (err) {
        const saved = readCache<BootstrapResponse>(cacheKey);
        const signedOut = err instanceof ApiError && err.status === 401;
        if (saved && !signedOut && !(err instanceof StaleSessionError) && !termRef.current.yearId) {
          applyBootstrapResponse(saved.data, saved.savedAt, isDemo, false);
        }
        throw err;
      }
    },
    [applyBootstrapResponse]
  );

  const loadModule = useCallback(
    async (mod: ModuleId, force: boolean, onSynced?: (at: string) => void) => {
      const wanted = termRef.current;
      const reg = regularityRef.current;
      const key = moduleCacheKey(mod, demoMode, wanted, reg);
      const stillShown = () =>
        !isTermModule(mod) ||
        (sameTerm(termRef.current, wanted) &&
          (mod !== "hallticket" || regularityRef.current === reg));

      await fetchModule<any>(key, () => fetchModuleData(mod, demoMode, wanted, reg, force), {
        force,
        ttl: moduleTtl(mod, key, !sameTerm(wanted, activeTermRef.current)),
        shouldCache: isCompleteAnswer,
        onData: (data, _fromCache, savedAt) => {
          if (!stillShown()) return;
          applyModuleData(mod, data);
          onSynced?.(data?.synced_at || savedAt);
        },
      });
    },
    [demoMode, applyModuleData]
  );

  /** Loads data a page shows next to its main data. The page keeps working if this fails. */
  const loadCompanion = useCallback(
    async (mod: ModuleId, force: boolean) => {
      const token = (companionTokensRef.current[mod] || 0) + 1;
      companionTokensRef.current[mod] = token;
      setLoadingModules((prev) => ({ ...prev, [mod]: true }));
      try {
        if (isTermModule(mod) && !termRef.current.yearId) await loadBootstrap(demoMode);
        await loadModule(mod, force);
      } catch {
        // Not essential for the page that asked for it
      } finally {
        if (companionTokensRef.current[mod] === token) {
          setLoadingModules((prev) => ({ ...prev, [mod]: false }));
        }
      }
    },
    [demoMode, loadBootstrap, loadModule]
  );

  /** Shows saved data for a page at once and brings it up to date in the background. */
  const loadRouteData = useCallback(
    async (targetRoute: NavRoute, { force = false, boot = false } = {}) => {
      loadTokenRef.current += 1;
      const token = loadTokenRef.current;
      const isLatest = () => loadTokenRef.current === token;

      const mainModule: ModuleId = targetRoute === "dashboard" ? "attendance" : targetRoute;
      const needsTerm = isTermModule(mainModule);
      const hasSavedData = () =>
        (!needsTerm || Boolean(termRef.current.yearId)) &&
        readCache(moduleCacheKey(mainModule, demoMode, termRef.current, regularityRef.current)) !==
          null;

      setModuleError(null);
      setRefreshing(true);
      setModuleLoading(!hasSavedData());

      try {
        const waitForTerm = needsTerm && !termRef.current.yearId;
        const refreshCurrentTerm =
          targetRoute === "dashboard" &&
          (boot || (force && sameTerm(termRef.current, activeTermRef.current)));
        const bootstrapped = waitForTerm || refreshCurrentTerm;
        if (bootstrapped) {
          await loadBootstrap(demoMode, force);
          if (!isLatest()) return;
        } else if (boot) {
          loadBootstrap(demoMode).catch(() => {});
        }

        if (targetRoute === "fees") ensureFeeCatalog();
        for (const mod of COMPANION_MODULES[targetRoute]) {
          void loadCompanion(mod, force && !(bootstrapped && mod === "timetable"));
        }
        await loadModule(mainModule, force && !bootstrapped, (at) => {
          if (isLatest()) setLastSynced(at);
        });
      } catch (err) {
        if (err instanceof StaleSessionError) return;
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!isLatest()) return;
        setModuleError({
          message: err instanceof Error && err.message ? err.message : "The ERP did not answer.",
          isStaleData: hasSavedData(),
        });
      } finally {
        if (isLatest()) {
          setModuleLoading(false);
          setRefreshing(false);
        }
      }
    },
    [demoMode, ensureFeeCatalog, handleUnauthorized, loadBootstrap, loadCompanion, loadModule]
  );
  const loadRouteDataRef = useRef(loadRouteData);
  loadRouteDataRef.current = loadRouteData;

  useEffect(() => {
    if (!authenticated) return;
    const sessionKey = demoMode ? "demo" : "live";
    if (bootedSessionRef.current === sessionKey) return;
    bootedSessionRef.current = sessionKey;
    void loadRouteDataRef.current(routeRef.current, { boot: true });
  }, [authenticated, demoMode]);

  /** Preloads the JS bundle for a route on hover without triggering an ERP scrape. */
  const prefetchRoute = useCallback(
    (targetRoute: NavRoute) => {
      PAGES[targetRoute].preload();
    },
    []
  );
  const prefetchRouteRef = useRef(prefetchRoute);
  prefetchRouteRef.current = prefetchRoute;

  // Once per session, after the first data has arrived, so it never slows down the first page
  const sessionReady = authenticated && Boolean(bootstrap);
  useEffect(() => {
    if (!sessionReady) return;
    const timers = WARMUP_MODULES.map((mod, index) =>
      setTimeout(() => prefetchRouteRef.current(mod), 1500 + index * 600)
    );
    return () => timers.forEach((t) => clearTimeout(t));
  }, [sessionReady]);

  const handleNavigate = (next: NavRoute) => {
    routeRef.current = next;
    setRoute(next);
    void loadRouteData(next);
  };

  const loadCrtAttendance = useCallback(
    async (force = false) => {
      if (!authenticated || demoMode || !hasCrtMenu) return;
      const cacheKey = "live:crt_attendance_v1";
      const cached = readCache<CrtAttendanceResponse>(cacheKey);
      if (cached && cached.data?.registered === true) {
        setCrtAttendance(cached.data);
      }

      const schedule = detectCrtSchedule(timetable?.weekly, readManualCrtCluster(activeUid));
      const crtToday = isCrtDay(schedule, todayIso);
      const ttl = getCrtCacheTtlMs(Boolean(cached?.data?.registered), crtToday);
      if (!force && cached && isCacheFresh(cached, ttl)) {
        return;
      }

      const knownCount =
        !force && cached?.data?.registered === true && typeof cached.data.total_hours === "number"
          ? cached.data.total_hours
          : undefined;
      try {
        const res = await dedupInFlight(
          cacheKey,
          () =>
            api.crtAttendance(false, {
              knownCount,
              crtPath: crtAttendancePath || undefined,
              refresh: force,
            }),
          force
        );
        if (res.registered === false) {
          writeCache(cacheKey, { registered: false });
          setCrtAttendance({ registered: false });
          return;
        }
        if (res.unchanged && cached?.data?.registered === true) {
          writeCache(cacheKey, cached.data);
          setCrtAttendance(cached.data);
          return;
        }
        writeCache(cacheKey, res);
        setCrtAttendance(res);
      } catch {
        // Non-blocking: Attendance page keeps working even if CRT page is slow
      }
    },
    [authenticated, demoMode, hasCrtMenu, timetable?.weekly, activeUid, todayIso, crtAttendancePath]
  );

  // Only fetch CRT when the student opens the Attendance tab and has the CRT sidebar link
  useEffect(() => {
    if (route === "attendance" && authenticated && !demoMode && hasCrtMenu) {
      void loadCrtAttendance(false);
    }
  }, [route, authenticated, demoMode, hasCrtMenu, loadCrtAttendance]);

  const handleRefresh = () => {
    if (route === "attendance" && hasCrtMenu && !demoMode) {
      void loadCrtAttendance(true);
    }
    void loadRouteData(route, { force: true });
  };

  const handleTermChange = (nextYear: string, nextSem: string) => {
    const next: Term = { yearId: nextYear, semId: nextSem };
    if (!nextYear || !nextSem || sameTerm(next, termRef.current)) return;
    clearTermData();
    showTerm(next);
    setFallbackNotice(null);
    showSavedData(TERM_MODULES, demoMode);
    void loadRouteData(routeRef.current);
  };

  const handleRegularityChange = (next: string) => {
    regularityRef.current = next;
    setRegularity(next);
    setHallticket(null);
    showSavedData(["hallticket"], demoMode);
    void loadRouteData("hallticket");
  };

  useEffect(() => {
    if (!authenticated || demoMode) {
      setRetryHandler(null);
      return;
    }
    setRetryHandler(() => loadRouteDataRef.current(routeRef.current, { force: true }));
    return () => setRetryHandler(null);
  }, [authenticated, demoMode, setRetryHandler]);

  const handleSwitchToPrevTerm = prevTerm
    ? () => handleTermChange(prevTerm.yearId, prevTerm.semId)
    : undefined;

  const handleLoginSuccess = (isDemo: boolean, username = "") => {
    resetSession();
    if (!isDemo && username) {
      try {
        const lastUid = (dataStore().getItem(LAST_UID_KEY) || "").trim();
        if (lastUid && lastUid.toLowerCase() !== username.trim().toLowerCase()) clearAllCache();
      } catch {
        // Ignore storage errors
      }
    }
    if (!isDemo) setSessionEnded(false);
    setSessionExpired(false);
    setDemoMode(isDemo);
    setAuthenticated(true);
  };

  const handleLogout = async () => {
    const wasDemo = demoMode;
    if (!wasDemo) {
      await api.logout().catch(() => {});
    }
    resetSession();
    clearAllCache();
    setActiveCacheUser("");
    setActiveAvatarScope("");
    setSessionExpired(false);
    setAuthenticated(false);
    setDemoMode(false);
    routeRef.current = "dashboard";
    setRoute("dashboard");
  };

  const hasDataForRoute = (r: NavRoute): boolean => {
    switch (r) {
      case "dashboard":
      case "attendance":
        return shownSubjects.length > 0;
      case "courses":
        return Boolean(courses?.courses?.length);
      case "exams":
        return Boolean(
          exams?.end_results?.length || exams?.seating?.length || exams?.answer_scripts?.length
        );
      case "fees":
        return Boolean(fees?.payments?.length || fees?.sem_fee_structure?.length);
      case "profile":
        return Boolean(profile);
      case "timetable":
        return Object.values(timetable?.weekly || {}).some((slots) => slots.length > 0);
      case "cgpa":
        return Boolean(cgpa?.courses?.length);
      case "counselling":
        return Boolean(counselling);
      case "hallticket":
        return Boolean(hallticket);
      case "library":
        return Boolean(library);
      case "feedback":
        return Boolean(feedbackPending);
      default:
        return true;
    }
  };

  if (checkingAuth) {
    return (
      <div role="status" className="flex min-h-[100dvh] items-center justify-center px-4 text-center text-sm text-ink-secondary">
        {slowPending ? "The university ERP is slow, still waiting" : "Opening EasyKLERP"}
      </div>
    );
  }

  if (!authenticated) {
    return <LoginPage onSuccess={handleLoginSuccess} sessionExpired={sessionExpired} />;
  }

  const buildScopedPhotoUrl = (raw?: string) => {
    if (!raw) return "";
    if (raw.startsWith("data:")) return raw;
    const base = raw.split("?")[0] || "/api/profile/photo";
    const qs = new URLSearchParams();
    if (activeUid) qs.set("uid", activeUid);
    qs.set("v", String(sessionNonce));
    return `${base}?${qs.toString()}`;
  };

  const scopedProfileSummary = bootstrap?.profile_summary
    ? {
        ...bootstrap.profile_summary,
        photo_url: buildScopedPhotoUrl(bootstrap.profile_summary.photo_url),
      }
    : null;

  const scopedProfile = profile
    ? {
        ...profile,
        summary: {
          ...profile.summary,
          photo_url: buildScopedPhotoUrl(profile.summary?.photo_url),
        },
      }
    : null;

  return (
    <>
      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={handleNavigate}
        subjects={shownSubjects}
        tcbrMode={tcbrMode}
        feeCatalog={feeCatalog}
        exams={exams}
        onEnsureCatalog={ensureFeeCatalog}
        onOpenWrapped={() => setWrappedOpen(true)}
        onOpenFreeSlots={() => setFreeSlotsOpen(true)}
        onTogglePrivacy={togglePrivacyBlur}
        onToggleExamMode={() => {
          if (route !== "dashboard") handleNavigate("dashboard");
          setExamModeOverride((prev) => (prev === null ? true : !prev));
        }}
        onToggleTheme={toggleTheme}
        onCycleAccent={() =>
          chooseLook(LOOKS[(LOOKS.findIndex((l) => l.id === look) + 1) % LOOKS.length].id)
        }
        onExportIcs={() => {
          if (shownTimetable) {
            downloadTimetableIcs(shownTimetable, calendar, yearLabel, semLabel);
          }
        }}
        onCopyTodayTimetable={() => {
          const text = formatTodayTimetableWhatsApp(
            shownTimetable?.today_day || "TODAY",
            shownTimetable?.today || []
          );
          void copyToClipboard(text);
        }}
      />

      <ErrorBoundary resetKey={`${route}:${wrappedOpen}:${freeSlotsOpen}:${telegramOpen}`}>
        <Suspense fallback={null}>
          {wrappedOpen && (
            <KlWrappedModal
              isOpen
              onClose={() => setWrappedOpen(false)}
              academicYear={yearLabel}
              semester={semLabel}
              profile={scopedProfile?.summary || scopedProfileSummary}
              subjects={shownSubjects}
              tcbrMode={tcbrMode}
              cgpaData={cgpa}
              exams={exams}
              accentId={paletteId}
            />
          )}
          {telegramOpen && (
            <TelegramAlertsModal
              onClose={() => setTelegramOpen(false)}
              snapshot={telegramData}
              isDemo={demoMode}
            />
          )}
          {freeSlotsOpen && (
            <FreeSlotMatcherModal
              isOpen
              onClose={() => setFreeSlotsOpen(false)}
              weekly={timetable?.weekly}
              isDemo={demoMode}
            />
          )}
        </Suspense>
      </ErrorBoundary>

      <AppShell
        route={route}
        onNavigate={handleNavigate}
        onPrefetch={prefetchRoute}
        demoMode={demoMode}
        profile={scopedProfileSummary}
        studyYear={studyYear}
        termOptions={termOptions}
        activeYearId={activeTerm.yearId}
        yearId={yearId}
        semId={semId}
        onTermChange={handleTermChange}
        lastSynced={lastSynced}
        refreshing={refreshing || moduleLoading}
        onRefresh={handleRefresh}
        onLogout={() => void handleLogout()}
        theme={theme}
        onToggleTheme={toggleTheme}
        look={look}
        onChangeLook={chooseLook}
        onOpenCommandPalette={() => setCmdOpen(true)}
        attendanceDiff={attendanceDiff}
        onDismissDiff={handleDismissDiff}
        onOpenWrapped={() => setWrappedOpen(true)}
        onOpenTelegram={telegramReady || import.meta.env.DEV ? () => setTelegramOpen(true) : undefined}
      >
        <TopBanner activeRoute={route} onNavigate={handleNavigate} />
        {moduleError?.isStaleData && (
          <div className="mb-5">
            <Notice
              tone="warn"
              title={`This could not be updated. You see data from ${formatRelativeTime(lastSynced).toLowerCase()}.`}
              action={<Button onClick={handleRefresh}>Try again</Button>}
            >
              {moduleError.message}
            </Notice>
          </div>
        )}

        {moduleLoading && !hasDataForRoute(route) ? (
          <PageSkeleton route={route} />
        ) : moduleError && !hasDataForRoute(route) ? (
          <Panel flush>
            <Empty
              title="This page could not be loaded"
              action={
                <>
                  <Button look="primary" onClick={handleRefresh}>
                    Try again
                  </Button>
                  {(lastError?.errorCode === "KLERP_TIMEOUT" || lastError?.errorCode === "KLERP_UNAVAILABLE") && (
                    <a
                      href="https://newerp.kluniversity.in"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonClass()}
                    >
                      Open the official ERP
                    </a>
                  )}
                </>
              }
            >
              {moduleError.message}
            </Empty>
          </Panel>
        ) : (
          <ErrorBoundary resetKey={`${route}:${yearId}:${semId}`}>
            <Suspense fallback={<PageSkeleton route={route} />}>
            {route === "dashboard" && (
              <DashboardPage
                profile={scopedProfile?.summary || scopedProfileSummary}
                subjects={shownSubjects}
                tcbrMode={tcbrMode}
                weeklyTimetable={timetable?.weekly}
                cgpa={cgpa}
                exams={exams}
                fees={fees}
                counselling={counselling}
                loadingModules={loadingModules}
                onNavigate={handleNavigate}
                fallbackNotice={fallbackNotice}
                onDismissFallbackNotice={() => setFallbackNotice(null)}
                yearLabel={yearLabel}
                semLabel={semLabel}
                classworkStart={calendar.classworkStart}
                calendarConfig={calendar}
                onSwitchToPrevTerm={handleSwitchToPrevTerm}
                prevTermLabel={prevTerm?.label}
                streakScope={demoMode || !isActiveTerm ? undefined : activeUid}
                onOpenWrapped={() => setWrappedOpen(true)}
                examModeOverride={examModeOverride}
                onToggleExamMode={() =>
                  setExamModeOverride((prev) => (prev === null ? true : !prev))
                }
                todayStatus={todayStatus}
                checkingTodayStatus={checkingTodayStatus}
                onRecheckTodayStatus={() => void fetchTodayStatus(true)}
              />
            )}
            {route === "attendance" && (
              <AttendancePage
                subjects={subjects}
                timetable={timetable}
                tcbrMode={tcbrMode}
                onModeChange={setTcbrMode}
                termDefaults={bootstrap?.defaults}
                selectedYearLabel={yearLabel}
                selectedSemLabel={semLabel}
                onSwitchToPrevTerm={handleSwitchToPrevTerm}
                prevTermLabel={prevTerm?.label}
                attendanceDiff={attendanceDiff}
                crtAttendance={crtAttendance}
                userKey={activeUid}
              />
            )}
            {route === "courses" && (
              <CoursesPage courses={courses?.courses || NO_COURSES} loading={moduleLoading} />
            )}
            {route === "exams" && (
              <ExamsPage
                exams={exams}
                loading={moduleLoading}
                isDemo={demoMode}
                yearId={yearId}
                semId={semId}
                termOptions={termOptions}
                onTermChange={handleTermChange}
              />
            )}
            {route === "fees" && (
              <FeesPage
                fees={fees}
                catalog={feeCatalog}
                loading={moduleLoading}
                loadingCatalog={catalogLoading}
              />
            )}
            {route === "profile" && <ProfilePage profile={scopedProfile} loading={moduleLoading} />}
            {route === "timetable" && (
              <TimetablePage
                timetable={shownTimetable}
                subjects={shownSubjects}
                tcbrMode={tcbrMode}
                calendarConfig={calendar}
                yearLabel={yearLabel}
                semLabel={semLabel}
                onOpenFreeSlots={() => setFreeSlotsOpen(true)}
              />
            )}
            {route === "cgpa" && (
              <CgpaPage
                cgpa={cgpa}
                loading={moduleLoading}
                isDemo={demoMode}
                userKey={activeUid}
                activeSubjects={shownSubjects}
                activeCourses={courses?.courses || NO_COURSES}
                coursesLoading={loadingModules.courses}
                studyYear={studyYear}
                selectedYearLabel={yearLabel}
                selectedSemLabel={semLabel}
                onSwitchToActiveTerm={
                  activeTerm.yearId && !isActiveTerm
                    ? () => handleTermChange(activeTerm.yearId, activeTerm.semId)
                    : undefined
                }
                onOpenWrapped={() => setWrappedOpen(true)}
              />
            )}
            {route === "library" && <LibraryPage library={library} loading={moduleLoading} />}
            {route === "feedback" && (
              <FeedbackPage
                pending={feedbackPending}
                loading={moduleLoading}
                isDemo={demoMode}
                userKey={activeUid}
                onSubmitted={(_savedItemId, updatedCourses) => {
                  const totalCount = updatedCourses.reduce((sum, c) => sum + c.components.length, 0);
                  const submittedCount = updatedCourses.reduce(
                    (sum, c) => sum + c.components.filter((comp) => comp.submitted).length,
                    0
                  );
                  const nextPending: FeedbackPendingResponse = {
                    synced_at: new Date().toISOString(),
                    courses: updatedCourses,
                    total_count: totalCount,
                    submitted_count: submittedCount,
                    total_pending: Math.max(0, totalCount - submittedCount),
                  };
                  setFeedbackPending(nextPending);
                  writeCache(
                    moduleCacheKey("feedback", demoMode, termRef.current, regularityRef.current),
                    nextPending
                  );
                }}
              />
            )}
            {route === "counselling" && (
              <CounsellingPage data={counselling} loading={moduleLoading} />
            )}
            {route === "hallticket" && (
              <HallticketPage
                data={hallticket}
                loading={moduleLoading}
                yearId={yearId}
                semId={semId}
                regularity={regularity}
                onRegularityChange={handleRegularityChange}
              />
            )}
            </Suspense>
          </ErrorBoundary>
        )}
      </AppShell>
    </>
  );
};
