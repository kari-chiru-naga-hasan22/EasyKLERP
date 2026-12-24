import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, ExternalLink, RefreshCw } from "lucide-react";
import { AppShell, type ThemeMode } from "@/components/AppShell";
import { CommandPalette } from "@/components/CommandPalette";
import { FreeSlotMatcherModal } from "@/components/FreeSlotMatcherModal";
import { KlWrappedModal } from "@/components/KlWrappedModal";
import { MadeBySunnyBadge } from "@/components/MadeBySunnyBadge";
import { PageSkeleton } from "@/components/PageSkeleton";
import { useErpHealth } from "@/context/ErpHealthContext";
import { usePrivacy } from "@/context/PrivacyContext";
import { api, ApiError } from "@/lib/api";
import {
  computeAndPersistAttendanceDiff,
  dismissAttendanceDiff,
  getDemoSampleDiff,
  getDiffScopeKey,
  readActiveAttendanceDiff,
  type AttendanceDiffRecord,
} from "@/lib/attendanceDiff";
import {
  cleanLegacyCache,
  clearAllCache,
  formatRelativeTime,
  getModuleTTL,
  isCacheFresh,
  LAST_UID_KEY,
  readCache,
  setActiveCacheUser,
  writeCache,
} from "@/lib/cache";
import { DEMO_BOOTSTRAP } from "@/lib/demoData";
import { downloadTimetableIcs } from "@/lib/icsExport";
import { dedupInFlight, fetchModule, prefetchModule } from "@/lib/queryManager";
import { HEARTBEAT_INTERVAL_MS, sendTelemetryBeacon } from "@/lib/telemetry";
import {
  applyStudioAccent,
  getSavedStudioAccent,
  STUDIO_ACCENTS,
  type StudioAccentId,
} from "@/lib/themes";
import { copyToClipboard, formatTodayTimetableWhatsApp } from "@/lib/whatsappCopy";
import type {
  AttendanceSubject,
  BootstrapResponse,
  CgpaResponse,
  CounsellingResponse,
  CoursesResponse,
  ExamsResponse,
  FeeCatalogResponse,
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
import { AttendancePage } from "@/pages/AttendancePage";
import { CgpaPage } from "@/pages/CgpaPage";
import { CounsellingPage } from "@/pages/CounsellingPage";
import { CoursesPage } from "@/pages/CoursesPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { ExamsPage } from "@/pages/ExamsPage";
import { FeesPage } from "@/pages/FeesPage";
import { HallticketPage } from "@/pages/HallticketPage";
import { LibraryPage } from "@/pages/LibraryPage";
import { LoginPage } from "@/pages/LoginPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { TimetablePage } from "@/pages/TimetablePage";

export const App: React.FC = () => {
  const [authenticated, setAuthenticated] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [sessionNonce, setSessionNonce] = useState<number>(() => Date.now());
  const [route, setRoute] = useState<NavRoute>("dashboard");

  const [yearId, setYearId] = useState(DEMO_BOOTSTRAP.defaults.academic_year_id);
  const [semId, setSemId] = useState(DEMO_BOOTSTRAP.defaults.semester_id);
  const [studyYear, setStudyYear] = useState(DEMO_BOOTSTRAP.defaults.study_year);
  const [termOptions, setTermOptions] = useState<TermOptionsBundle>(DEMO_BOOTSTRAP.options);
  const [tcbrMode, setTcbrMode] = useState<TcbrMode>("official");

  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [activeTerm, setActiveTerm] = useState<{ yearId: string; semId: string } | null>(null);
  const loadedTermRef = useRef<{ yearId: string; semId: string } | null>(null);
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

  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [moduleLoading, setModuleLoading] = useState(false);
  const [loadingModules, setLoadingModules] = useState<{
    cgpa: boolean;
    fees: boolean;
    exams: boolean;
    courses: boolean;
  }>({ cgpa: false, fees: false, exams: false, courses: false });
  const bootedSessionRef = useRef<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [moduleError, setModuleError] = useState<{ message: string; isStaleData: boolean } | null>(null);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem("easyklerp_theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const [accentId, setAccentId] = useState<StudioAccentId>(() => getSavedStudioAccent());
  const [cmdOpen, setCmdOpen] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [freeSlotsOpen, setFreeSlotsOpen] = useState(false);
  const [examModeOverride, setExamModeOverride] = useState<boolean | null>(null);
  const [attendanceDiff, setAttendanceDiff] = useState<AttendanceDiffRecord | null>(null);
  const [todayStatus, setTodayStatus] = useState<TodayAttendanceStatusResponse | null>(null);
  const [checkingTodayStatus, setCheckingTodayStatus] = useState(false);
  const todayStatusCacheRef = useRef<{ key: string; fetchedAt: number; data: TodayAttendanceStatusResponse } | null>(null);
  const { togglePrivacyBlur } = usePrivacy();
  const { slowPending, lastError, setRetryHandler } = useErpHealth();

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    applyStudioAccent(accentId, theme);
    try {
      localStorage.setItem("easyklerp_theme", theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme, accentId]);

  useEffect(() => {
    if (checkingAuth) return;
    const activeView = !authenticated ? "login" : demoMode ? "demo" : route;
    sendTelemetryBeacon(activeView);

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        sendTelemetryBeacon(activeView, { force: true });
      }
    }, HEARTBEAT_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [checkingAuth, authenticated, demoMode, route]);

  const diffScopeKey = getDiffScopeKey(demoMode ? "demo" : "live", yearId, semId, tcbrMode);

  const fetchTodayStatus = useCallback(
    async (force = false) => {
      if (!authenticated || subjects.length === 0 || !timetable) return;
      const istNow = new Date(Date.now() + 5.5 * 3600000);
      const dateIso = istNow.toISOString().slice(0, 10);
      const days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
      const dayKey = days[istNow.getUTCDay()] || timetable.today_day || "MON";
      const slots = timetable.weekly?.[dayKey] || timetable.today || [];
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

      const cacheKey = `${demoMode ? "demo" : "live"}:${yearId}:${semId}:${dateIso}`;
      const cached = todayStatusCacheRef.current;
      if (!force && cached && cached.key === cacheKey && Date.now() - cached.fetchedAt < 3 * 60 * 1000) {
        setTodayStatus(cached.data);
        return;
      }

      setCheckingTodayStatus(true);
      try {
        const res = await api.attendanceTodayStatus(demoMode, dateIso, comps);
        todayStatusCacheRef.current = { key: cacheKey, fetchedAt: Date.now(), data: res };
        setTodayStatus(res);
      } catch {
        // Non-blocking background check
      } finally {
        setCheckingTodayStatus(false);
      }
    },
    [authenticated, demoMode, subjects, timetable, yearId, semId]
  );

  useEffect(() => {
    if (authenticated && subjects.length > 0 && timetable) {
      void fetchTodayStatus(false);
    }
  }, [authenticated, subjects, timetable, fetchTodayStatus]);

  useEffect(() => {
    if (!authenticated || subjects.length === 0) {
      setAttendanceDiff(null);
      return;
    }
    if (demoMode) {
      const existing = readActiveAttendanceDiff(diffScopeKey);
      if (existing?.dismissed) {
        setAttendanceDiff(null);
      } else {
        setAttendanceDiff(getDemoSampleDiff());
      }
      return;
    }
    const diff = computeAndPersistAttendanceDiff(diffScopeKey, subjects, tcbrMode);
    setAttendanceDiff(diff);
  }, [authenticated, demoMode, subjects, tcbrMode, diffScopeKey]);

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

  const ensureFeeCatalog = useCallback(() => {
    if (!authenticated || feeCatalog || catalogLoading) return;
    setCatalogLoading(true);
    void api
      .feeCatalog(demoMode)
      .then((res) => setFeeCatalog(res))
      .catch(() => {})
      .finally(() => setCatalogLoading(false));
  }, [authenticated, feeCatalog, catalogLoading, demoMode]);

  const handleUnauthorized = useCallback(() => {
    setAuthenticated(false);
    setDemoMode(false);
  }, []);

  const hydrateDashboardModulesFromCache = useCallback(
    (isDemo: boolean, yId: string, sId: string) => {
      const prefix = isDemo ? "demo" : "live";
      const cachedCgpa = readCache<CgpaResponse>(`${prefix}:cgpa`);
      if (cachedCgpa?.data) setCgpa(cachedCgpa.data);

      const cachedFees = readCache<FeesResponse>(`${prefix}:fees`);
      if (cachedFees?.data) setFees(cachedFees.data);

      const cachedExams = readCache<ExamsResponse>(`${prefix}:exams_v2:${yId}:${sId}:`);
      if (cachedExams?.data) setExams(cachedExams.data);

      const cachedCourses = readCache<CoursesResponse>(`${prefix}:courses_v3:${yId}:${sId}:`);
      if (cachedCourses?.data) setCourses(cachedCourses.data);
    },
    []
  );

  const resetAllUserState = useCallback(() => {
    setBootstrap(null);
    setFallbackNotice(null);
    setSubjects([]);
    setTimetable(null);
    setCourses(null);
    setExams(null);
    setFees(null);
    setFeeCatalog(null);
    setProfile(null);
    setCgpa(null);
    setCounselling(null);
    setHallticket(null);
    setLibrary(null);
    setTodayStatus(null);
    setAttendanceDiff(null);
    setLastSynced(null);
    bootedSessionRef.current = null;
    loadedTermRef.current = null;
  }, []);

  const applyBootstrapResponse = useCallback(
    (data: BootstrapResponse, savedAt: string, isDemo = false) => {
      const newUid = (data.profile_summary?.university_id || "").trim();
      if (!isDemo && newUid) {
        try {
          const prevUid = (localStorage.getItem(LAST_UID_KEY) || "").trim();
          if (prevUid && prevUid !== newUid) {
            clearAllCache();
            setCourses(null);
            setExams(null);
            setFees(null);
            setProfile(null);
            setCgpa(null);
            setCounselling(null);
            setHallticket(null);
            setLibrary(null);
            setTodayStatus(null);
            setAttendanceDiff(null);
            setSessionNonce(Date.now());
          }
          localStorage.setItem(LAST_UID_KEY, newUid);
        } catch {
          // Ignore storage errors
        }
        setActiveCacheUser(newUid);
      }

      setBootstrap(data);
      setFallbackNotice(data.fallback_notice || null);
      setSubjects(data.attendance.subjects || []);
      setTimetable({ ...data.timetable, synced_at: data.synced_at || savedAt });
      setYearId(data.defaults.academic_year_id);
      setSemId(data.defaults.semester_id);
      setActiveTerm({
        yearId: data.defaults.academic_year_id,
        semId: data.defaults.semester_id,
      });
      loadedTermRef.current = {
        yearId: data.defaults.academic_year_id,
        semId: data.defaults.semester_id,
      };
      setStudyYear(data.defaults.study_year);
      setTermOptions(data.options);
      setLastSynced(savedAt);
      const prefix = isDemo ? "demo" : "live";
      writeCache(
        `${prefix}:attendance:${data.defaults.academic_year_id}:${data.defaults.semester_id}:`,
        data.attendance
      );
      writeCache(
        `${prefix}:timetable:${data.defaults.academic_year_id}:${data.defaults.semester_id}:`,
        data.timetable
      );
      hydrateDashboardModulesFromCache(
        isDemo,
        data.defaults.academic_year_id,
        data.defaults.semester_id
      );
      if (!isDemo && newUid) {
        void fetch("/api/telegram/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            university_id: newUid,
            attendance: data.attendance?.subjects || [],
            timetable_weekly: data.timetable?.weekly || {},
            synced_at: data.synced_at || savedAt,
          }),
        }).catch(() => {
          // Silent fire-and-forget sync
        });
      }
    },
    [hydrateDashboardModulesFromCache]
  );

  // Instant startup: check localStorage cache for <20ms first paint, then verify session
  useEffect(() => {
    cleanLegacyCache();
    const todayStr = new Date().toLocaleDateString("en-CA");
    const cachedLive = readCache<BootstrapResponse>("live:bootstrap");
    const isSameDayCache =
      Boolean(cachedLive?.data?.detected_on_date) &&
      cachedLive?.data?.detected_on_date === todayStr;

    if (cachedLive?.data && isSameDayCache) {
      // Instant render from local cache (<20ms) only when detected date matches today;
      // the [authenticated, demoMode] effect below handles the single /api/bootstrap refresh.
      setAuthenticated(true);
      setDemoMode(false);
      setCheckingAuth(false);
      applyBootstrapResponse(cachedLive.data, cachedLive.savedAt, false);
      return;
    }

    // Cold start or date-boundary rollover: check status and let loadBootstrap fetch once
    (async () => {
      try {
        const st = await api.status();
        if (st.authenticated) {
          setAuthenticated(true);
          setDemoMode(false);
        }
      } catch {
        // Offline or unauthenticated
      } finally {
        setCheckingAuth(false);
      }
    })();
  }, [applyBootstrapResponse]);

  const applyRouteData = useCallback((targetRoute: NavRoute, data: any) => {
    if (!data) return;
    switch (targetRoute) {
      case "attendance":
        setSubjects(data.subjects || []);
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
    }
  }, []);

  const warmupDashboardModules = useCallback(
    async (isDemo: boolean, yId: string, sId: string, force = false) => {
      const prefix = isDemo ? "demo" : "live";
      const cgpaKey = `${prefix}:cgpa`;
      const feesKey = `${prefix}:fees`;
      const examsKey = `${prefix}:exams_v2:${yId}:${sId}:`;

      const cgpaTtl = getModuleTTL("cgpa", false);
      const feesTtl = getModuleTTL("fees", false);
      const examsTtl = getModuleTTL("exams", false);

      const needCgpa = force || !isCacheFresh(readCache<CgpaResponse>(cgpaKey), cgpaTtl);
      const needFees = force || !isCacheFresh(readCache<FeesResponse>(feesKey), feesTtl);
      const needExams = force || !isCacheFresh(readCache<ExamsResponse>(examsKey), examsTtl);

      if (!needCgpa && !needFees && !needExams) return;

      setLoadingModules((prev) => ({
        ...prev,
        cgpa: needCgpa,
        fees: needFees,
        exams: needExams,
      }));

      const tasks: Promise<unknown>[] = [];

      if (needCgpa) {
        tasks.push(
          fetchModule<CgpaResponse>(cgpaKey, () => api.cgpa(isDemo, force), {
            force,
            ttl: cgpaTtl,
            onData: (d) => {
              if (d) setCgpa(d);
            },
          })
            .catch(() => {})
            .finally(() => setLoadingModules((prev) => ({ ...prev, cgpa: false })))
        );
      }

      if (needFees) {
        tasks.push(
          fetchModule<FeesResponse>(feesKey, () => api.fees(isDemo, force), {
            force,
            ttl: feesTtl,
            onData: (d) => {
              if (d) setFees(d);
            },
          })
            .catch(() => {})
            .finally(() => setLoadingModules((prev) => ({ ...prev, fees: false })))
        );
      }

      if (needExams) {
        tasks.push(
          fetchModule<ExamsResponse>(examsKey, () => api.exams(isDemo, yId, sId, force), {
            force,
            ttl: examsTtl,
            shouldCache: (d: any) =>
              !((d?.seating?.length ?? 0) === 0 && (d?.answer_scripts?.length ?? 0) > 0),
            onData: (d) => {
              if (d) setExams(d);
            },
          })
            .catch(() => {})
            .finally(() => setLoadingModules((prev) => ({ ...prev, exams: false })))
        );
      }

      await Promise.allSettled(tasks);
    },
    []
  );

  const loadBootstrap = useCallback(
    async (isDemo: boolean, force = false) => {
      const cacheKey = isDemo ? "demo:bootstrap" : "live:bootstrap";
      const todayStr = new Date().toLocaleDateString("en-CA");
      const cached = readCache<BootstrapResponse>(cacheKey);
      const isSameDay =
        Boolean(cached?.data?.detected_on_date) &&
        cached?.data?.detected_on_date === todayStr;

      if (cached?.data && (isDemo || isSameDay)) {
        applyBootstrapResponse(cached.data, cached.savedAt, isDemo);
      }

      setRefreshing(true);
      try {
        const fresh = await dedupInFlight(`bootstrap:${isDemo ? "demo" : "live"}`, () =>
          api.bootstrap(isDemo)
        );
        const saved = writeCache(cacheKey, fresh);
        applyBootstrapResponse(fresh, saved.savedAt, isDemo);
        void warmupDashboardModules(
          isDemo,
          fresh.defaults.academic_year_id,
          fresh.defaults.semester_id,
          force
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        }
      } finally {
        setRefreshing(false);
      }
    },
    [handleUnauthorized, applyBootstrapResponse, warmupDashboardModules]
  );

  useEffect(() => {
    if (!authenticated) {
      bootedSessionRef.current = null;
      return;
    }
    const sessionKey = demoMode ? "demo" : "live";
    if (bootedSessionRef.current === sessionKey) return;
    bootedSessionRef.current = sessionKey;
    void loadBootstrap(demoMode, false);
  }, [authenticated, demoMode, loadBootstrap]);

  // Speculative prefetcher using smart TTLs and in-flight deduplication
  const prefetchRoute = useCallback(
    (targetRoute: NavRoute) => {
      if (!authenticated) return;
      const isTermScoped = ["attendance", "courses", "exams", "timetable", "hallticket"].includes(
        targetRoute
      );
      const cacheModuleKey =
        targetRoute === "exams"
          ? "exams_v2"
          : targetRoute === "courses"
          ? "courses_v3"
          : targetRoute;
      const cacheKey = isTermScoped
        ? `${demoMode ? "demo" : "live"}:${cacheModuleKey}:${yearId}:${semId}:${
            targetRoute === "hallticket" ? "Regular" : ""
          }`
        : `${demoMode ? "demo" : "live"}:${cacheModuleKey}`;

      const isPast =
        isTermScoped &&
        Boolean(
          activeTerm &&
            (yearId !== activeTerm.yearId || (activeTerm.semId && semId !== activeTerm.semId))
        );
      const ttl = getModuleTTL(targetRoute, isPast);

      switch (targetRoute) {
        case "cgpa":
          prefetchModule(cacheKey, () => api.cgpa(demoMode), ttl);
          break;
        case "courses":
          prefetchModule(cacheKey, () => api.courses(demoMode, yearId, semId), ttl);
          break;
        case "exams":
          prefetchModule(
            cacheKey,
            () => api.exams(demoMode, yearId, semId),
            ttl,
            (d: any) => !((d?.seating?.length ?? 0) === 0 && (d?.answer_scripts?.length ?? 0) > 0)
          );
          break;
        case "fees":
          prefetchModule(cacheKey, () => api.fees(demoMode), ttl);
          break;
        case "profile":
          prefetchModule(cacheKey, () => api.profile(demoMode), ttl);
          break;
        case "counselling":
          prefetchModule(cacheKey, () => api.counselling(demoMode), ttl);
          break;
        case "timetable":
          prefetchModule(cacheKey, () => api.timetable(demoMode, yearId, semId), ttl);
          break;
        case "attendance":
          prefetchModule(cacheKey, () => api.attendance(demoMode, yearId, semId), ttl);
          break;
        case "hallticket":
          prefetchModule(cacheKey, () => api.hallticket(demoMode, yearId, semId, "Regular"), ttl);
          break;
        case "library":
          prefetchModule(cacheKey, () => api.library(demoMode), ttl);
          break;
      }
    },
    [authenticated, demoMode, yearId, semId, activeTerm]
  );

  // Staggered Post-Login Warmup Queue (400ms intervals, cancelled on unmount/logout)
  useEffect(() => {
    if (!authenticated || demoMode) return;
    const warmupQueue: NavRoute[] = [
      "cgpa",
      "courses",
      "exams",
      "profile",
      "fees",
      "counselling",
    ];
    const timers: ReturnType<typeof setTimeout>[] = [];

    warmupQueue.forEach((routeToWarm, index) => {
      const timer = setTimeout(() => {
        prefetchRoute(routeToWarm);
      }, (index + 1) * 400);
      timers.push(timer);
    });

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [authenticated, demoMode, prefetchRoute]);

  const handlePrefetch = useCallback(
    (targetRoute: NavRoute) => {
      prefetchRoute(targetRoute);
      if (targetRoute === "fees") {
        ensureFeeCatalog();
      }
    },
    [prefetchRoute, ensureFeeCatalog]
  );

  // Stale-While-Revalidate (SWR) tab & term loader: instant cached render (<20ms) + non-blocking background sync
  const loadRouteData = useCallback(
    async (
      targetRoute: NavRoute,
      yId: string,
      sId: string,
      reg = "Regular",
      forceRefresh = false
    ) => {
      if (!authenticated) return;
      setModuleError(null);

      if (targetRoute === "dashboard") {
        if (forceRefresh) {
          await loadBootstrap(demoMode, true);
        }
        return;
      }

      const isTermScoped = ["attendance", "courses", "exams", "timetable", "hallticket"].includes(
        targetRoute
      );
      const cacheModuleKey =
        targetRoute === "exams"
          ? "exams_v2"
          : targetRoute === "courses"
          ? "courses_v3"
          : targetRoute;
      const cacheKey = isTermScoped
        ? `${demoMode ? "demo" : "live"}:${cacheModuleKey}:${yId}:${sId}:${
            targetRoute === "hallticket" ? reg : ""
          }`
        : `${demoMode ? "demo" : "live"}:${cacheModuleKey}`;

      const isPast =
        isTermScoped &&
        Boolean(
          activeTerm &&
            (yId !== activeTerm.yearId || (activeTerm.semId && sId !== activeTerm.semId))
        );
      const ttl = getModuleTTL(targetRoute, isPast);

      // Check if we already have data in local cache
      const cached = readCache<any>(cacheKey);
      const hadCache = Boolean(cached?.data);

      // If no cached data exists at all, show layout-matched shimmer skeleton
      if (!hadCache) {
        setModuleLoading(true);
      }
      setRefreshing(true);

      try {
        await fetchModule(
          cacheKey,
          async () => {
            switch (targetRoute) {
              case "attendance":
                return await api.attendance(demoMode, yId, sId, forceRefresh);
              case "courses":
                return await api.courses(demoMode, yId, sId, forceRefresh);
              case "exams":
                return await api.exams(demoMode, yId, sId, forceRefresh);
              case "fees":
                return await api.fees(demoMode, forceRefresh);
              case "profile":
                return await api.profile(demoMode, forceRefresh);
              case "timetable":
                return await api.timetable(demoMode, yId, sId, forceRefresh);
              case "cgpa":
                return await api.cgpa(demoMode, forceRefresh);
              case "counselling":
                return await api.counselling(demoMode, forceRefresh);
              case "hallticket":
                return await api.hallticket(demoMode, yId, sId, reg, forceRefresh);
              case "library":
                return await api.library(demoMode, forceRefresh);
              default:
                return null;
            }
          },
          {
            force: forceRefresh,
            ttl,
            shouldCache:
              targetRoute === "exams"
                ? (d: any) =>
                    !((d?.seating?.length ?? 0) === 0 && (d?.answer_scripts?.length ?? 0) > 0)
                : undefined,
            onData: (data, fromCache) => {
              applyRouteData(targetRoute, data);
              if (fromCache && cached) {
                setLastSynced(cached.savedAt);
              } else {
                setLastSynced(data?.synced_at || new Date().toISOString());
              }
            },
          }
        );

        if (targetRoute === "fees" && !feeCatalog) {
          ensureFeeCatalog();
        }
        if (targetRoute === "cgpa" && !courses) {
          const cKey = `${demoMode ? "demo" : "live"}:courses_v3:${yId}:${sId}:`;
          const cTtl = getModuleTTL("courses", isPast);
          setLoadingModules((prev) => ({ ...prev, courses: true }));
          void fetchModule(
            cKey,
            () => api.courses(demoMode, yId, sId, forceRefresh),
            {
              force: forceRefresh,
              ttl: cTtl,
              onData: (cData) => {
                if (cData) setCourses(cData);
              },
            }
          )
            .catch(() => {})
            .finally(() => setLoadingModules((prev) => ({ ...prev, courses: false })));
        }
        if (targetRoute === "attendance") {
          const ttKey = `${demoMode ? "demo" : "live"}:timetable:${yId}:${sId}:`;
          const ttTtl = getModuleTTL("timetable", isPast);
          void fetchModule(
            ttKey,
            () => api.timetable(demoMode, yId, sId, forceRefresh),
            {
              force: forceRefresh,
              ttl: ttTtl,
              onData: (ttData) => {
                if (ttData) setTimetable(ttData);
              },
            }
          ).catch(() => {});
        }
      } catch (err: any) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          return;
        }
        setModuleError({
          message: err?.message || "Failed to communicate with KLERP",
          isStaleData: hadCache,
        });
      } finally {
        setModuleLoading(false);
        setRefreshing(false);
      }
    },
    [
      authenticated,
      demoMode,
      activeTerm,
      feeCatalog,
      ensureFeeCatalog,
      handleUnauthorized,
      applyRouteData,
      loadBootstrap,
    ]
  );

  const handleNavigate = (next: NavRoute) => {
    setRoute(next);
    void loadRouteData(next, yearId, semId);
  };

  const handleTermChange = (nextYear: string, nextSem: string) => {
    if (nextYear === yearId && nextSem === semId) return;
    setYearId(nextYear);
    setSemId(nextSem);
    setFallbackNotice(null);

    const prefix = demoMode ? "demo" : "live";
    const cachedAtt = readCache<{ subjects?: AttendanceSubject[] }>(
      `${prefix}:attendance:${nextYear}:${nextSem}:`
    );
    const cachedTt = readCache<TimetableResponse>(
      `${prefix}:timetable:${nextYear}:${nextSem}:`
    );

    if (cachedAtt?.data) {
      setSubjects(cachedAtt.data.subjects || []);
      loadedTermRef.current = { yearId: nextYear, semId: nextSem };
    } else {
      setSubjects([]);
    }
    if (cachedTt?.data) {
      setTimetable(cachedTt.data);
    }

    if (route === "dashboard") {
      void loadRouteData("attendance", nextYear, nextSem);
    } else {
      void loadRouteData(route, nextYear, nextSem);
    }
  };

  useEffect(() => {
    if (!authenticated || demoMode) {
      setRetryHandler(null);
      return;
    }
    setRetryHandler(async () => {
      await loadRouteData(route, yearId, semId, "Regular", true);
    });
    return () => setRetryHandler(null);
  }, [authenticated, demoMode, route, yearId, semId, loadRouteData, setRetryHandler]);

  const handleSwitchToPrevTerm = () => {
    const prevSem =
      termOptions.semesters.find((s) => s.label.toLowerCase().includes("odd")) ||
      termOptions.semesters.find((s) => s.id !== semId);
    if (prevSem) {
      handleTermChange(yearId, prevSem.id);
    }
  };

  const handleLogout = async () => {
    if (!demoMode) {
      await api.logout().catch(() => {});
    }
    clearAllCache();
    setActiveCacheUser("");
    resetAllUserState();
    setSessionNonce(Date.now());
    setAuthenticated(false);
    setDemoMode(false);
    setRoute("dashboard");
  };

  const hasDataForRoute = (r: NavRoute): boolean => {
    switch (r) {
      case "dashboard":
        return subjects.length > 0 || Boolean(cgpa || exams);
      case "attendance":
        return subjects.length > 0;
      case "courses":
        return Boolean(courses?.courses && courses.courses.length > 0);
      case "exams":
        return Boolean(
          exams &&
            ((exams.end_results && exams.end_results.length > 0) ||
              (exams.seating && exams.seating.length > 0) ||
              (exams.answer_scripts && exams.answer_scripts.length > 0))
        );
      case "fees":
        return Boolean(
          fees &&
            ((fees.payments && fees.payments.length > 0) ||
              (fees.sem_fee_structure && fees.sem_fee_structure.length > 0))
        );
      case "profile":
        return Boolean(profile);
      case "timetable":
        return Boolean(
          timetable &&
            ((timetable.today && timetable.today.length > 0) ||
              (timetable.weekly && Object.keys(timetable.weekly).length > 0))
        );
      case "cgpa":
        return Boolean(cgpa && cgpa.courses && cgpa.courses.length > 0);
      case "counselling":
        return Boolean(counselling);
      case "hallticket":
        return Boolean(hallticket);
      case "library":
        return Boolean(library);
      default:
        return true;
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-[100dvh] bg-canvas flex flex-col items-center justify-center gap-3 text-xs font-mono text-ink-secondary px-4 text-center">
        <span>
          {slowPending
            ? "Official KL ERP is responding slowly — waiting for newerp.kluniversity.in..."
            : "Checking EasyKLERP session..."}
        </span>
        <MadeBySunnyBadge />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <LoginPage
        onSuccess={(isDemo) => {
          resetAllUserState();
          setSessionNonce(Date.now());
          setDemoMode(isDemo);
          setAuthenticated(true);
        }}
      />
    );
  }

  const activeUid = (bootstrap?.profile_summary?.university_id || "").trim();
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
        subjects={subjects}
        tcbrMode={tcbrMode}
        feeCatalog={feeCatalog}
        exams={exams}
        onEnsureCatalog={ensureFeeCatalog}
        onOpenWrapped={() => setWrappedOpen(true)}
        onOpenFreeSlots={() => setFreeSlotsOpen(true)}
        onTogglePrivacy={togglePrivacyBlur}
        onToggleExamMode={() => {
          setRoute("dashboard");
          setExamModeOverride((prev) => (prev === null ? true : !prev));
        }}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        onCycleAccent={() =>
          setAccentId((prev) => {
            const idx = STUDIO_ACCENTS.findIndex((a) => a.id === prev);
            return STUDIO_ACCENTS[(idx + 1) % STUDIO_ACCENTS.length].id;
          })
        }
        onExportIcs={() => {
          if (timetable) {
            downloadTimetableIcs(
              timetable,
              bootstrap?.defaults?.active_calendar,
              termOptions.academic_years.find((y) => y.id === yearId)?.label,
              termOptions.semesters.find((s) => s.id === semId)?.label
            );
          }
        }}
        onCopyTodayTimetable={() => {
          const text = formatTodayTimetableWhatsApp(
            timetable?.today_day || "TODAY",
            timetable?.today || []
          );
          void copyToClipboard(text);
        }}
      />

      <KlWrappedModal
        isOpen={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        academicYear={
          termOptions.academic_years.find((y) => y.id === yearId)?.label ||
          bootstrap?.defaults?.academic_year_label ||
          "2026-2027"
        }
        semester={
          termOptions.semesters.find((s) => s.id === semId)?.label ||
          bootstrap?.defaults?.semester_label ||
          "Odd Sem"
        }
        profile={scopedProfile?.summary || scopedProfileSummary}
        subjects={subjects}
        tcbrMode={tcbrMode}
        cgpaData={cgpa}
        exams={exams}
        accentId={accentId}
      />

      <FreeSlotMatcherModal
        isOpen={freeSlotsOpen}
        onClose={() => setFreeSlotsOpen(false)}
        weekly={timetable?.weekly}
        isDemo={demoMode}
      />

      <AppShell
        route={route}
        onNavigate={handleNavigate}
        onPrefetch={handlePrefetch}
        demoMode={demoMode}
        profile={scopedProfileSummary}
        studyYear={studyYear}
        termOptions={termOptions}
        yearId={yearId}
        semId={semId}
        onTermChange={handleTermChange}
        lastSynced={lastSynced}
        refreshing={refreshing || moduleLoading}
        onRefresh={() => void loadRouteData(route, yearId, semId, "Regular", true)}
        onLogout={() => void handleLogout()}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        accentId={accentId}
        onChangeAccent={setAccentId}
        onOpenCommandPalette={() => setCmdOpen(true)}
        attendanceDiff={attendanceDiff}
        onDismissDiff={() => {
          dismissAttendanceDiff(diffScopeKey);
          setAttendanceDiff(null);
        }}
        onOpenWrapped={() => setWrappedOpen(true)}
        onOpenTelegramAlerts={async () => {
          const uid = (
            scopedProfile?.summary?.university_id ||
            scopedProfileSummary?.university_id ||
            bootstrap?.profile_summary?.university_id ||
            ""
          ).trim();
          if (!uid) {
            return "Load your ERP data first before linking Telegram.";
          }
          try {
            const res = await fetch("/api/telegram/link", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                university_id: uid,
                attendance: subjects,
                timetable_weekly: timetable?.weekly || {},
                synced_at: lastSynced || bootstrap?.synced_at || new Date().toISOString(),
              }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok || !body?.deep_link_url || !body?.tg_app_url || !body?.start_command) {
              return body?.detail || "Telegram alerts are not configured yet.";
            }
            return {
              deep_link_url: String(body.deep_link_url),
              tg_app_url: String(body.tg_app_url),
              start_command: String(body.start_command),
              bot_username: String(body.bot_username || "EasyKLERPBot"),
              expires_in_seconds: Number(body.expires_in_seconds || 600),
            };
          } catch {
            return "Could not reach Telegram alerts service.";
          }
        }}
      >
        {/* Subtle Non-Blocking Banner if Fetch Failed but Stale Data Exists */}
        {moduleError && moduleError.isStaleData && (
          <div className="mb-4 rounded-lg border border-brass/30 bg-brass/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-brass">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Could not reach KLERP ({moduleError.message}) — showing cached data from{" "}
                {formatRelativeTime(lastSynced)}.
              </span>
            </div>
            <button
              onClick={() => void loadRouteData(route, yearId, semId, "Regular", true)}
              className="underline font-mono text-[11px] hover:text-ink-primary shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Layout-Matched Shimmer Skeleton if Initial Fetch with No Cache */}
        {moduleLoading && !hasDataForRoute(route) ? (
          <PageSkeleton route={route} />
        ) : moduleError && !hasDataForRoute(route) ? (
          /* Explicit Error Card with 1-Click Retry */
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-8 text-center space-y-4">
            <AlertCircle className="h-9 w-9 text-rose-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display font-bold text-ink-primary text-base">
                Unable to Load {route.toUpperCase()}
              </h3>
              <p className="text-xs text-ink-secondary max-w-md mx-auto">{moduleError.message}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                onClick={() => void loadRouteData(route, yearId, semId, "Regular", true)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-emerald px-4 py-2 text-xs font-mono font-bold text-white shadow-sm hover:bg-emerald-600 transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Now</span>
              </button>
              {(lastError?.errorCode === "KLERP_TIMEOUT" ||
                lastError?.errorCode === "KLERP_UNAVAILABLE") && (
                <a
                  href="https://newerp.kluniversity.in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-4 py-2 text-xs font-mono font-medium text-ink-primary hover:border-brass"
                >
                  <span>Check Official ERP</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        ) : (
          <>
            {route === "dashboard" && (
              <DashboardPage
                subjects={subjects}
                tcbrMode={tcbrMode}
                todaySlots={timetable?.today || []}
                todayDay={timetable?.today_day || "MON"}
                weeklyTimetable={timetable?.weekly}
                cgpa={cgpa}
                exams={exams}
                fees={fees}
                counselling={counselling}
                loadingModules={loadingModules}
                onNavigate={handleNavigate}
                fallbackNotice={fallbackNotice}
                onDismissFallbackNotice={() => setFallbackNotice(null)}
                yearLabel={
                  termOptions.academic_years.find((y) => y.id === yearId)?.label ||
                  bootstrap?.defaults?.academic_year_label ||
                  "2026-2027"
                }
                semLabel={
                  termOptions.semesters.find((s) => s.id === semId)?.label ||
                  bootstrap?.defaults?.semester_label ||
                  "Odd Sem"
                }
                classworkStart={bootstrap?.defaults?.active_calendar?.classworkStart}
                calendarConfig={bootstrap?.defaults?.active_calendar}
                onSwitchToPrevTerm={handleSwitchToPrevTerm}
                attendanceDiff={attendanceDiff}
                onDismissDiff={() => {
                  dismissAttendanceDiff(diffScopeKey);
                  setAttendanceDiff(null);
                }}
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
                selectedYearLabel={
                  termOptions.academic_years.find((y) => y.id === yearId)?.label ||
                  bootstrap?.defaults?.academic_year_label
                }
                selectedSemLabel={
                  termOptions.semesters.find((s) => s.id === semId)?.label ||
                  bootstrap?.defaults?.semester_label
                }
                onSwitchToPrevTerm={handleSwitchToPrevTerm}
                attendanceDiff={attendanceDiff}
                onDismissDiff={() => {
                  dismissAttendanceDiff(diffScopeKey);
                  setAttendanceDiff(null);
                }}
              />
            )}
            {route === "courses" && (
              <CoursesPage courses={courses?.courses || []} loading={moduleLoading} />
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
                timetable={timetable}
                subjects={subjects}
                tcbrMode={tcbrMode}
                calendarConfig={bootstrap?.defaults?.active_calendar}
                yearLabel={
                  termOptions.academic_years.find((y) => y.id === yearId)?.label ||
                  bootstrap?.defaults?.academic_year_label
                }
                semLabel={
                  termOptions.semesters.find((s) => s.id === semId)?.label ||
                  bootstrap?.defaults?.semester_label
                }
                onOpenFreeSlots={() => setFreeSlotsOpen(true)}
              />
            )}
            {route === "cgpa" && (
              <CgpaPage
                cgpa={cgpa}
                loading={moduleLoading}
                isDemo={demoMode}
                activeSubjects={subjects}
                activeCourses={courses?.courses || []}
                coursesLoading={loadingModules.courses}
                studyYear={studyYear}
                selectedYearLabel={
                  termOptions.academic_years.find((y) => y.id === yearId)?.label ||
                  bootstrap?.defaults?.academic_year_label
                }
                selectedSemLabel={
                  termOptions.semesters.find((s) => s.id === semId)?.label ||
                  bootstrap?.defaults?.semester_label
                }
                onSwitchToActiveTerm={
                  activeTerm && (activeTerm.yearId !== yearId || activeTerm.semId !== semId)
                    ? () => handleTermChange(activeTerm.yearId, activeTerm.semId)
                    : undefined
                }
                onOpenWrapped={() => setWrappedOpen(true)}
              />
            )}
            {route === "library" && <LibraryPage library={library} loading={moduleLoading} />}
            {route === "counselling" && (
              <CounsellingPage data={counselling} loading={moduleLoading} />
            )}
            {route === "hallticket" && (
              <HallticketPage
                data={hallticket}
                loading={moduleLoading}
                onRegularityChange={(reg) => void loadRouteData("hallticket", yearId, semId, reg)}
              />
            )}
          </>
        )}
      </AppShell>
    </>
  );
};
