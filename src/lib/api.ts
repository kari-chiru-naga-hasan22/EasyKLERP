import {
  DEMO_BOOTSTRAP,
  DEMO_CGPA,
  DEMO_COUNSELLING,
  DEMO_COURSES,
  DEMO_EXAMS,
  DEMO_FEE_CATALOG,
  DEMO_FEES,
  DEMO_HALLTICKET,
  DEMO_PROFILE,
  DEMO_SUBJECTS_CURRENT,
  DEMO_TIMETABLE,
} from "./demoData";
import type {
  AttendanceResponse,
  BootstrapResponse,
  CgpaResponse,
  CounsellingResponse,
  CoursesResponse,
  ExamsResponse,
  FeeCatalogResponse,
  FeesResponse,
  HallticketResponse,
  ProfileResponse,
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

  bootstrap: async (demo: boolean): Promise<BootstrapResponse> => {
    if (demo) return { ...DEMO_BOOTSTRAP, synced_at: new Date().toISOString() };
    return fetchJson<BootstrapResponse>("/api/bootstrap");
  },

  attendance: async (demo: boolean, yearId: string, semId: string): Promise<AttendanceResponse> => {
    if (demo) {
      return {
        synced_at: new Date().toISOString(),
        subjects: DEMO_SUBJECTS_CURRENT,
        options: DEMO_BOOTSTRAP.options,
      };
    }
    const qs = new URLSearchParams({ year_id: yearId, sem_id: semId });
    return fetchJson<AttendanceResponse>(`/api/attendance?${qs.toString()}`);
  },

  courses: async (demo: boolean, yearId: string, semId: string): Promise<CoursesResponse> => {
    if (demo) return { ...DEMO_COURSES, synced_at: new Date().toISOString() };
    const qs = new URLSearchParams({ year_id: yearId, sem_id: semId });
    return fetchJson<CoursesResponse>(`/api/courses?${qs.toString()}`);
  },

  courseHandout: async (handoutUrl: string) => {
    const qs = new URLSearchParams({ url: handoutUrl });
    return fetchJson<{ synced_at: string } & import("./types").HandoutDetail>(
      `/api/courses/handout?${qs.toString()}`
    );
  },

  exams: async (demo: boolean, yearId: string, semId: string): Promise<ExamsResponse> => {
    if (demo) return { ...DEMO_EXAMS, synced_at: new Date().toISOString() };
    const qs = new URLSearchParams({ year_id: yearId, sem_id: semId });
    return fetchJson<ExamsResponse>(`/api/exams?${qs.toString()}`);
  },

  fees: async (demo: boolean): Promise<FeesResponse> => {
    if (demo) return { ...DEMO_FEES, synced_at: new Date().toISOString() };
    return fetchJson<FeesResponse>("/api/fees");
  },

  feeCatalog: async (demo: boolean): Promise<FeeCatalogResponse> => {
    if (demo) return { ...DEMO_FEE_CATALOG, synced_at: new Date().toISOString() };
    return fetchJson<FeeCatalogResponse>("/api/fees/catalog");
  },

  profile: async (demo: boolean): Promise<ProfileResponse> => {
    if (demo) return { ...DEMO_PROFILE, synced_at: new Date().toISOString() };
    return fetchJson<ProfileResponse>("/api/profile");
  },

  timetable: async (demo: boolean, yearId: string, semId: string): Promise<TimetableResponse> => {
    if (demo) return { ...DEMO_TIMETABLE, synced_at: new Date().toISOString() };
    const qs = new URLSearchParams({ year_id: yearId, sem_id: semId });
    return fetchJson<TimetableResponse>(`/api/timetable?${qs.toString()}`);
  },

  cgpa: async (demo: boolean): Promise<CgpaResponse> => {
    if (demo) return { ...DEMO_CGPA, synced_at: new Date().toISOString() };
    return fetchJson<CgpaResponse>("/api/cgpa");
  },

  counselling: async (demo: boolean): Promise<CounsellingResponse> => {
    if (demo) return { ...DEMO_COUNSELLING, synced_at: new Date().toISOString() };
    return fetchJson<CounsellingResponse>("/api/counselling");
  },

  hallticket: async (
    demo: boolean,
    yearId: string,
    semId: string,
    regularity = "Regular"
  ): Promise<HallticketResponse> => {
    if (demo) return { ...DEMO_HALLTICKET, synced_at: new Date().toISOString() };
    const qs = new URLSearchParams({ year_id: yearId, sem_id: semId, regularity });
    return fetchJson<HallticketResponse>(`/api/hallticket?${qs.toString()}`);
  },
};
