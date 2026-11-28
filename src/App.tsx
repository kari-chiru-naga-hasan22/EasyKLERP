import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { api, ApiError } from "@/lib/api";
import { clearAllCache, readCache, writeCache } from "@/lib/cache";
import { DEMO_BOOTSTRAP } from "@/lib/demoData";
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

  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [moduleLoading, setModuleLoading] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const handleUnauthorized = useCallback(() => {
    setAuthenticated(false);
    setDemoMode(false);
  }, []);

  // Check existing stateless HttpOnly session on mount
  useEffect(() => {
    (async () => {
      try {
        const st = await api.status();
        if (st.authenticated) {
          setAuthenticated(true);
          setDemoMode(false);
        }
      } catch {
        // Offline or local demo
      } finally {
        setCheckingAuth(false);
      }
    })();
  }, []);

  const loadBootstrap = useCallback(
    async (isDemo: boolean) => {
      const cacheKey = isDemo ? "demo:bootstrap" : "live:bootstrap";
      const cached = readCache<BootstrapResponse>(cacheKey);
      if (cached) {
        setBootstrap(cached.data);
        setSubjects(cached.data.attendance.subjects);
        setTimetable({ ...cached.data.timetable, synced_at: cached.savedAt });
        setYearId(cached.data.defaults.academic_year_id);
        setSemId(cached.data.defaults.semester_id);
        setStudyYear(cached.data.defaults.study_year);
        setTermOptions(cached.data.options);
        setLastSynced(cached.savedAt);
      }

      setRefreshing(true);
      try {
        const fresh = await api.bootstrap(isDemo);
        const saved = writeCache(cacheKey, fresh);
        setBootstrap(fresh);
        setSubjects(fresh.attendance.subjects);
        setTimetable({ ...fresh.timetable, synced_at: fresh.synced_at });
        setYearId(fresh.defaults.academic_year_id);
        setSemId(fresh.defaults.semester_id);
        setStudyYear(fresh.defaults.study_year);
        setTermOptions(fresh.options);
        setLastSynced(saved.savedAt);

        // Pre-warm lightweight dashboard widgets in background
        const [cgpaRes, examsRes, feesRes, counsRes] = await Promise.allSettled([
          api.cgpa(isDemo),
          api.exams(isDemo, fresh.defaults.academic_year_id, fresh.defaults.semester_id),
          api.fees(isDemo),
          api.counselling(isDemo),
        ]);
        if (cgpaRes.status === "fulfilled") setCgpa(cgpaRes.value);
        if (examsRes.status === "fulfilled") setExams(examsRes.value);
        if (feesRes.status === "fulfilled") setFees(feesRes.value);
        if (counsRes.status === "fulfilled") setCounselling(counsRes.value);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        }
      } finally {
        setRefreshing(false);
      }
    },
    [handleUnauthorized]
  );

  useEffect(() => {
    if (authenticated) {
      void loadBootstrap(demoMode);
    }
  }, [authenticated, demoMode, loadBootstrap]);

  // Lazy-load tab-specific endpoints on navigation or term switch
  const loadRouteData = useCallback(
    async (targetRoute: NavRoute, yId: string, sId: string, reg = "Regular") => {
      if (!authenticated) return;
      setModuleLoading(true);
      try {
        if (targetRoute === "attendance") {
          const res = await api.attendance(demoMode, yId, sId);
          setSubjects(res.subjects);
          setLastSynced(res.synced_at);
        } else if (targetRoute === "courses") {
          const res = await api.courses(demoMode, yId, sId);
          setCourses(res);
          setLastSynced(res.synced_at);
        } else if (targetRoute === "exams") {
          const res = await api.exams(demoMode, yId, sId);
          setExams(res);
          setLastSynced(res.synced_at);
        } else if (targetRoute === "fees") {
          const feesRes = await api.fees(demoMode);
          setFees(feesRes);
          setLastSynced(feesRes.synced_at);
          if (!feeCatalog) {
            setCatalogLoading(true);
            try {
              const catRes = await api.feeCatalog(demoMode);
              setFeeCatalog(catRes);
            } finally {
              setCatalogLoading(false);
            }
          }
        } else if (targetRoute === "profile") {
          const res = await api.profile(demoMode);
          setProfile(res);
          setLastSynced(res.synced_at);
        } else if (targetRoute === "timetable") {
          const res = await api.timetable(demoMode, yId, sId);
          setTimetable(res);
          setLastSynced(res.synced_at);
        } else if (targetRoute === "cgpa") {
          const res = await api.cgpa(demoMode);
          setCgpa(res);
          setLastSynced(res.synced_at);
        } else if (targetRoute === "counselling") {
          const res = await api.counselling(demoMode);
          setCounselling(res);
          setLastSynced(res.synced_at);
        } else if (targetRoute === "hallticket") {
          const res = await api.hallticket(demoMode, yId, sId, reg);
          setHallticket(res);
          setLastSynced(res.synced_at);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        }
      } finally {
        setModuleLoading(false);
      }
    },
    [authenticated, demoMode, feeCatalog, handleUnauthorized]
  );

  const handleNavigate = (next: NavRoute) => {
    setRoute(next);
    void loadRouteData(next, yearId, semId);
  };

  const handleTermChange = (nextYear: string, nextSem: string) => {
    setYearId(nextYear);
    setSemId(nextSem);
    void loadRouteData(route, nextYear, nextSem);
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

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#0C0C0B] flex items-center justify-center text-xs font-mono text-[#9B968E]">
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
    <AppShell
      route={route}
      onNavigate={handleNavigate}
      demoMode={demoMode}
      profile={bootstrap?.profile_summary || null}
      studyYear={studyYear}
      termOptions={termOptions}
      yearId={yearId}
      semId={semId}
      onTermChange={handleTermChange}
      lastSynced={lastSynced}
      refreshing={refreshing || moduleLoading}
      onRefresh={() => void loadRouteData(route, yearId, semId)}
      onLogout={() => void handleLogout()}
    >
      {route === "dashboard" && (
        <DashboardPage
          subjects={subjects}
          tcbrMode={tcbrMode}
          todaySlots={timetable?.today || []}
          todayDay={timetable?.today_day || "MON"}
          cgpa={cgpa}
          exams={exams}
          fees={fees}
          counselling={counselling}
          onNavigate={handleNavigate}
        />
      )}
      {route === "attendance" && (
        <AttendancePage
          subjects={subjects}
          tcbrMode={tcbrMode}
          onModeChange={setTcbrMode}
        />
      )}
      {route === "courses" && (
        <CoursesPage courses={courses?.courses || []} loading={moduleLoading} />
      )}
      {route === "exams" && <ExamsPage exams={exams} loading={moduleLoading} />}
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
        <TimetablePage timetable={timetable} subjects={subjects} tcbrMode={tcbrMode} />
      )}
      {route === "cgpa" && <CgpaPage cgpa={cgpa} loading={moduleLoading} />}
      {route === "counselling" && <CounsellingPage data={counselling} loading={moduleLoading} />}
      {route === "hallticket" && (
        <HallticketPage
          data={hallticket}
          loading={moduleLoading}
          onRegularityChange={(reg) => void loadRouteData("hallticket", yearId, semId, reg)}
        />
      )}
    </AppShell>
  );
};
