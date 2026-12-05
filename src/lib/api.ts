import {
  DEMO_BOOKLET,
  DEMO_BOOTSTRAP,
  DEMO_CGPA,
  DEMO_COUNSELLING,
  DEMO_COURSES,
  DEMO_EXAMS,
  DEMO_FEE_CATALOG,
  DEMO_FEES,
  DEMO_HALLTICKET,
  DEMO_LIBRARY,
  DEMO_PROFILE,
  DEMO_QP_COURSES,
  DEMO_QP_LIST,
  DEMO_QP_OPTIONS,
  DEMO_QP_PAPER,
  DEMO_SUBJECTS_CURRENT,
  DEMO_TIMETABLE,
  getDemoTodayStatus,
} from "./demoData";
import type {
  AttendanceResponse,
  TodayAttendanceStatusResponse,
  BookletResponse,
  BootstrapResponse,
  CgpaMarksResponse,
  CgpaResponse,
  ConsolidateMarks,
  CounsellingResponse,
  CoursesResponse,
  ExamsResponse,
  FeeCatalogResponse,
  FeesResponse,
  HallticketResponse,
  LibraryResponse,
  ProfileResponse,
  QpCourseItem,
  QpListResponse,
  QpOptionsResponse,
  QpPaperResponse,
  TimetableResponse,
} from "./types";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.detail || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export const api = {
  getSavedCreds: () =>
    fetchJson<{ available: boolean; username: string | null }>("/api/auth/saved-creds"),

  initAuth: () =>
    fetchJson<{ captcha_image: string; ocr_available: boolean }>("/api/auth/init"),

  login: (payload: {
    username?: string;
    password?: string;
    captcha?: string;
    auto_solve_captcha: boolean;
    remember_me: boolean;
    use_saved_creds?: boolean;
  }) =>
    fetchJson<{ authenticated: boolean; username: string; auto_relogin_enabled: boolean }>(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify(payload) }
    ),

  logout: () => fetchJson<{ authenticated: boolean }>("/api/auth/logout", { method: "POST" }),

  status: () =>
    fetchJson<{ authenticated: boolean; username: string | null; auto_relogin_enabled: boolean }>(
      "/api/auth/status"
    ),

  bootstrap: async (
    demo: boolean,
    yearId = "",
    semId = "",
    skipProfile = false,
    refresh = false
  ): Promise<BootstrapResponse> => {
    if (demo) return { ...DEMO_BOOTSTRAP, synced_at: new Date().toISOString() };
    const params: Record<string, string> = {};
    if (yearId) params.year_id = yearId;
    if (semId) params.sem_id = semId;
    if (skipProfile) params.skip_profile = "1";
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    const queryStr = qs.toString();
    return fetchJson<BootstrapResponse>(queryStr ? `/api/bootstrap?${queryStr}` : "/api/bootstrap");
  },

  attendance: async (demo: boolean, yearId: string, semId: string, refresh = false): Promise<AttendanceResponse> => {
    if (demo) {
      return {
        synced_at: new Date().toISOString(),
        subjects: DEMO_SUBJECTS_CURRENT,
        options: DEMO_BOOTSTRAP.options,
      };
    }
    const params: Record<string, string> = { year_id: yearId, sem_id: semId };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    return fetchJson<AttendanceResponse>(`/api/attendance?${qs.toString()}`);
  },

  attendanceTodayStatus: async (
    demo: boolean,
    date: string,
    components: Array<{ key: string; register_url: string }>
  ): Promise<TodayAttendanceStatusResponse> => {
    if (demo) {
      return getDemoTodayStatus(DEMO_TIMETABLE.weekly, date);
    }
    return fetchJson<TodayAttendanceStatusResponse>("/api/attendance/today-status", {
      method: "POST",
      body: JSON.stringify({ date, components }),
    });
  },

  courses: async (demo: boolean, yearId: string, semId: string, refresh = false): Promise<CoursesResponse> => {
    if (demo) return { ...DEMO_COURSES, synced_at: new Date().toISOString() };
    const params: Record<string, string> = { year_id: yearId, sem_id: semId };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    return fetchJson<CoursesResponse>(`/api/courses?${qs.toString()}`);
  },

  courseHandout: async (handoutUrl: string, refresh = false) => {
    const params: Record<string, string> = { url: handoutUrl };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    return fetchJson<{ synced_at: string } & import("./types").HandoutDetail>(
      `/api/courses/handout?${qs.toString()}`
    );
  },

  exams: async (demo: boolean, yearId: string, semId: string, refresh = false): Promise<ExamsResponse> => {
    if (demo) return { ...DEMO_EXAMS, synced_at: new Date().toISOString() };
    const params: Record<string, string> = { year_id: yearId, sem_id: semId };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    return fetchJson<ExamsResponse>(`/api/exams?${qs.toString()}`);
  },

  booklet: async (url: string, demo = false): Promise<BookletResponse> => {
    if (demo || url.startsWith("#demo")) {
      return { ...DEMO_BOOKLET };
    }
    let b64 = "";
    try {
      b64 = btoa(unescape(encodeURIComponent(url)));
    } catch {
      b64 = btoa(url);
    }
    const params = new URLSearchParams({ b64, url });
    return fetchJson<BookletResponse>(`/api/exams/booklet?${params.toString()}`);
  },

  qpOptions: async (demo = false, refresh = false): Promise<QpOptionsResponse> => {
    if (demo) return { ...DEMO_QP_OPTIONS, synced_at: new Date().toISOString() };
    return fetchJson<QpOptionsResponse>(refresh ? "/api/exams/qp/options?refresh=true" : "/api/exams/qp/options");
  },

  qpCourses: async (
    yearId: string,
    semId: string,
    examType = "1",
    demo = false,
    refresh = false
  ): Promise<QpCourseItem[]> => {
    if (demo) {
      const key = `${yearId}-${semId}`;
      return DEMO_QP_COURSES[key] || DEMO_QP_COURSES["29-1"] || [];
    }
    const params: Record<string, string> = { year_id: yearId, sem_id: semId, exam_type: examType };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    const res = await fetchJson<{ courses: QpCourseItem[] }>(`/api/exams/qp/courses?${qs.toString()}`);
    return res.courses || [];
  },

  qpList: async (
    yearId: string,
    semId: string,
    courseId: string,
    examType = "1",
    demo = false,
    refresh = false
  ): Promise<QpListResponse> => {
    if (demo) {
      return {
        ...DEMO_QP_LIST,
        synced_at: new Date().toISOString(),
      };
    }
    const params: Record<string, string> = {
      year_id: yearId,
      sem_id: semId,
      course_id: courseId,
      exam_type: examType,
    };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    return fetchJson<QpListResponse>(`/api/exams/qp/list?${qs.toString()}`);
  },

  qpPaper: async (url: string, demo = false): Promise<QpPaperResponse> => {
    if (demo || url.startsWith("#demo")) {
      return { ...DEMO_QP_PAPER };
    }
    const params = new URLSearchParams({ url });
    return fetchJson<QpPaperResponse>(`/api/exams/qp/paper?${params.toString()}`);
  },

  fees: async (demo: boolean, refresh = false): Promise<FeesResponse> => {
    if (demo) return { ...DEMO_FEES, synced_at: new Date().toISOString() };
    return fetchJson<FeesResponse>(refresh ? "/api/fees?refresh=true" : "/api/fees");
  },

  feeCatalog: async (demo: boolean, refresh = false): Promise<FeeCatalogResponse> => {
    if (demo) return { ...DEMO_FEE_CATALOG, synced_at: new Date().toISOString() };
    return fetchJson<FeeCatalogResponse>(refresh ? "/api/fees/catalog?refresh=true" : "/api/fees/catalog");
  },

  profile: async (demo: boolean, refresh = false): Promise<ProfileResponse> => {
    if (demo) return { ...DEMO_PROFILE, synced_at: new Date().toISOString() };
    return fetchJson<ProfileResponse>(refresh ? "/api/profile?refresh=true" : "/api/profile");
  },

  timetable: async (demo: boolean, yearId: string, semId: string, refresh = false): Promise<TimetableResponse> => {
    if (demo) return { ...DEMO_TIMETABLE, synced_at: new Date().toISOString() };
    const params: Record<string, string> = { year_id: yearId, sem_id: semId };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    return fetchJson<TimetableResponse>(`/api/timetable?${qs.toString()}`);
  },

  cgpa: async (demo: boolean, refresh = false): Promise<CgpaResponse> => {
    if (demo) return { ...DEMO_CGPA, synced_at: new Date().toISOString() };
    return fetchJson<CgpaResponse>(refresh ? "/api/cgpa?refresh=true" : "/api/cgpa");
  },

  cgpaMarks: async (
    items: { course_code: string; detail_url?: string | null; term?: string }[],
    demo = false
  ): Promise<CgpaMarksResponse> => {
    if (demo) {
      const demoMarks: Record<string, ConsolidateMarks> = {};
      items.forEach((it) => {
        demoMarks[it.course_code] = {
          internal_marks: 38,
          external_marks: 44,
          total_marks: 82,
          external_theory_marks: 24,
          external_theory_status: "P",
          external_labs_marks: 20,
          external_labs_status: "P",
        };
      });
      return { synced_at: new Date().toISOString(), marks: demoMarks };
    }
    return fetchJson<CgpaMarksResponse>("/api/cgpa/marks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
  },

  counselling: async (demo: boolean, refresh = false): Promise<CounsellingResponse> => {
    if (demo) return { ...DEMO_COUNSELLING, synced_at: new Date().toISOString() };
    return fetchJson<CounsellingResponse>(refresh ? "/api/counselling?refresh=true" : "/api/counselling");
  },

  hallticket: async (
    demo: boolean,
    yearId: string,
    semId: string,
    regularity = "Regular",
    refresh = false
  ): Promise<HallticketResponse> => {
    if (demo) return { ...DEMO_HALLTICKET, synced_at: new Date().toISOString() };
    const params: Record<string, string> = { year_id: yearId, sem_id: semId, regularity };
    if (refresh) params.refresh = "true";
    const qs = new URLSearchParams(params);
    return fetchJson<HallticketResponse>(`/api/hallticket?${qs.toString()}`);
  },

  library: async (demo: boolean, refresh = false): Promise<LibraryResponse> => {
    if (demo) return { ...DEMO_LIBRARY, synced_at: new Date().toISOString() };
    return fetchJson<LibraryResponse>(refresh ? "/api/library?refresh=true" : "/api/library");
  },
};
