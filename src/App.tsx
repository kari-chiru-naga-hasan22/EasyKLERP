import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, RefreshCw } from "lucide-react";
import { AppShell, type ThemeMode } from "@/components/AppShell";
import { CommandPalette } from "@/components/CommandPalette";
import { PageSkeleton } from "@/components/PageSkeleton";
import { api, ApiError } from "@/lib/api";
import {
  cleanLegacyCache,
  clearAllCache,
  formatRelativeTime,
  getModuleTTL,
  readCache,
  writeCache,
} from "@/lib/cache";
import { DEMO_BOOTSTRAP } from "@/lib/demoData";
import { fetchModule, prefetchModule } from "@/lib/queryManager";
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
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [moduleError, setModuleError] = useState<{ message: string; isStaleData: boolean } | null>(null);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem("easyklerp_theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("easyklerp_theme", theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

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

  const applyBootstrapResponse = useCallback((data: BootstrapResponse, savedAt: string, isDemo = false) => {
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
    writeCache(`${prefix}:attendance:${data.defaults.academic_year_id}:${data.defaults.semester_id}:`, data.attendance);
    writeCache(`${prefix}:timetable:${data.defaults.academic_year_id}:${data.defaults.semester_id}:`, data.timetable);
  }, []);

  // Instant startup: check localStorage cache for <20ms first paint, then verify session
  useEffect(() => {
    cleanLegacyCache();
    const todayStr = new Date().toLocaleDateString("en-CA");
    const cachedLive = readCache<BootstrapResponse>("live:bootstrap");
    const isSameDayCache =
      Boolean(cachedLive?.data?.detected_on_date) &&
      cachedLive?.data?.detected_on_date === todayStr;

    if (cachedLive?.data && isSameDayCache) {
      // Instant render from local cache (<20ms) only when detected date matches today
      setAuthenticated(true);
      setDemoMode(false);
      setCheckingAuth(false);
      applyBootstrapResponse(cachedLive.data, cachedLive.savedAt);

      // Background fast revalidation without forcing stale term IDs
      void (async () => {
        try {
          const fresh = await api.bootstrap(false);
          const saved = writeCache("live:bootstrap", fresh);
          applyBootstrapResponse(fresh, saved.savedAt);
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
          }
        }
      })();
      return;
    }

    // Cold start or date-boundary rollover: check status and let backend auto-detect cleanly
    (async () => {
      try {
        const st = await api.status();
        if (st.authenticated) {
          setAuthenticated(true);
          setDemoMode(false);
          const fresh = await api.bootstrap(false);
          const saved = writeCache("live:bootstrap", fresh);
          applyBootstrapResponse(fresh, saved.savedAt);
        }
      } catch {
        // Offline or unauthenticated
      } finally {
        setCheckingAuth(false);
      }
    })();
  }, [handleUnauthorized, applyBootstrapResponse]);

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

  const loadBootstrap = useCallback(
    async (isDemo: boolean) => {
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
        const fresh = await api.bootstrap(isDemo);
        const saved = writeCache(cacheKey, fresh);
        applyBootstrapResponse(fresh, saved.savedAt, isDemo);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        }
      } finally {
        setRefreshing(false);
      }
    },
    [handleUnauthorized, applyBootstrapResponse]
  );

  useEffect(() => {
    if (authenticated) {
      void loadBootstrap(demoMode);
    }
  }, [authenticated, demoMode, loadBootstrap]);

  // Speculative prefetcher using smart TTLs and in-flight deduplication
  const prefetchRoute = useCallback(
    (targetRoute: NavRoute) => {
      if (!authenticated) return;
      const isTermScoped = ["attendance", "courses", "exams", "timetable", "hallticket"].includes(
        targetRoute
      );
      const cacheModuleKey = targetRoute === "exams" ? "exams_v2" : targetRoute;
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

      const isTermScoped = ["attendance", "courses", "exams", "timetable", "hallticket"].includes(
        targetRoute
      );
      const cacheModuleKey = targetRoute === "exams" ? "exams_v2" : targetRoute;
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
    setAuthenticated(false);
    setDemoMode(false);
    setFeeCatalog(null);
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
      <div className="min-h-screen bg-canvas flex items-center justify-center text-xs font-mono text-ink-secondary">
        Checking EasyKLERP session...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <LoginPage
        onSuccess={(isDemo) => {
          setDemoMode(isDemo);
          setAuthenticated(true);
        }}
      />
    );
  }

  return (
    <>
      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={handleNavigate}
        subjects={subjects}
        tcbrMode={tcbrMode}
        feeCatalog={feeCatalog}
        onEnsureCatalog={ensureFeeCatalog}
      />
      <AppShell
        route={route}
        onNavigate={handleNavigate}
        onPrefetch={handlePrefetch}
        demoMode={demoMode}
        profile={bootstrap?.profile_summary || null}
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
        onOpenCommandPalette={() => setCmdOpen(true)}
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
            <button
              onClick={() => void loadRouteData(route, yearId, semId, "Regular", true)}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald px-4 py-2 text-xs font-mono font-bold text-white shadow-sm hover:bg-emerald-600 transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Now</span>
            </button>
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
                onSwitchToPrevTerm={handleSwitchToPrevTerm}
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
            {route === "profile" && <ProfilePage profile={profile} loading={moduleLoading} />}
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
              />
            )}
            {route === "cgpa" && (
              <CgpaPage
                cgpa={cgpa}
                loading={moduleLoading}
                isDemo={demoMode}
                activeSubjects={subjects}
                activeCourses={courses?.courses || []}
                studyYear={studyYear}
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
