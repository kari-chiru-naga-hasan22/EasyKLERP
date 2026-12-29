import {
  DEMO_BOOKLET,
  DEMO_BOOTSTRAP,
  DEMO_CGPA,
  DEMO_COUNSELLING,
  DEMO_COURSES,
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
  getDemoExams,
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
  CrtAttendanceResponse,
  ExamsResponse,
  FeeCatalogResponse,
  FeedbackFormResponse,
  FeedbackPendingResponse,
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

export type ApiErrorCode =
  | "OFFLINE"
  | "KLERP_TIMEOUT"
  | "KLERP_UNAVAILABLE"
  | "KLERP_PAGE_ERROR"
  | "EASYKLERP_UNREACHABLE"
  | "INVALID_CREDENTIALS"
  | "CAPTCHA_FAILED"
  | "UNAUTHORIZED"
  | "INTERNAL_ERROR"
  | "HTTP_ERROR";

export type ErpHealthStatus = "ok" | "slow" | "down" | "offline";

export interface KlerpProbeResult {
  status: "ok" | "slow" | "down";
  latency_ms: number;
  checked_at: string;
  cached: boolean;
  circuit_open?: boolean;
  retry_after_s?: number;
  official_url: string;
}

export interface ErpHealthEvent {
  status?: ErpHealthStatus;
  latencyMs?: number;
  retryAfterS?: number;
  slowPending?: boolean;
  error?: ApiError | null;
}

type ErpHealthListener = (event: ErpHealthEvent) => void;
const _healthListeners = new Set<ErpHealthListener>();

export function subscribeErpHealthEvents(listener: ErpHealthListener): () => void {
  _healthListeners.add(listener);
  return () => {
    _healthListeners.delete(listener);
  };
}

function emitErpHealth(event: ErpHealthEvent): void {
  _healthListeners.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // ignore listener errors
    }
  });
}

export class ApiError extends Error {
  status: number;
  errorCode: ApiErrorCode;
  source?: string;
  latencyMs?: number;
  retryAfterS?: number;
  circuitOpen?: boolean;

  constructor(
    message: string,
    status: number,
    opts?: {
      errorCode?: ApiErrorCode;
      source?: string;
      latencyMs?: number;
      retryAfterS?: number;
      circuitOpen?: boolean;
    }
  ) {
    super(message);
    this.status = status;
    this.errorCode = opts?.errorCode || "HTTP_ERROR";
    this.source = opts?.source;
    this.latencyMs = opts?.latencyMs;
    this.retryAfterS = opts?.retryAfterS;
    this.circuitOpen = opts?.circuitOpen;
  }
}

let _inFlightCount = 0;
let _slowTimer: ReturnType<typeof setTimeout> | null = null;
const SLOW_LOADING_THRESHOLD_MS = 3500;
const _inFlightGets = new Map<string, Promise<unknown>>();

export function clearInFlightApiGets(): void {
  _inFlightGets.clear();
}

function beginInFlight(): void {
  _inFlightCount += 1;
  if (_inFlightCount === 1 && !_slowTimer) {
    _slowTimer = setTimeout(() => {
      if (_inFlightCount > 0) {
        emitErpHealth({ slowPending: true });
      }
    }, SLOW_LOADING_THRESHOLD_MS);
  }
}

function endInFlight(): void {
  _inFlightCount = Math.max(0, _inFlightCount - 1);
  if (_inFlightCount === 0) {
    if (_slowTimer) {
      clearTimeout(_slowTimer);
      _slowTimer = null;
    }
    emitErpHealth({ slowPending: false });
  }
}

let _klerpProbeCache: { data: KlerpProbeResult; fetchedAt: number } | null = null;
const KLERP_PROBE_CLIENT_TTL_MS = 60_000;

export async function probeKlerpHealth(force = false): Promise<KlerpProbeResult | null> {
  if (!force && _klerpProbeCache && Date.now() - _klerpProbeCache.fetchedAt < KLERP_PROBE_CLIENT_TTL_MS) {
    return _klerpProbeCache.data;
  }
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(force ? "/api/health/klerp?force=1" : "/api/health/klerp", {
      credentials: "include",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as KlerpProbeResult;
    _klerpProbeCache = { data, fetchedAt: Date.now() };
    if (data?.status === "down") {
      emitErpHealth({ status: "down", latencyMs: data.latency_ms, retryAfterS: data.retry_after_s });
    } else if (data?.status === "slow") {
      emitErpHealth({ status: "slow", latencyMs: data.latency_ms });
    } else if (data?.status === "ok") {
      emitErpHealth({ status: "ok", latencyMs: data.latency_ms, error: null });
    }
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(tid);
  }
}

function inferAuthErrorCode(status: number, detail: string): ApiErrorCode {
  if (status === 401) {
    const low = detail.toLowerCase();
    if (low.includes("captcha")) return "CAPTCHA_FAILED";
    if (low.includes("incorrect") || low.includes("password") || low.includes("username")) {
      return "INVALID_CREDENTIALS";
    }
    return "UNAUTHORIZED";
  }
  if (status === 500) return "INTERNAL_ERROR";
  return "HTTP_ERROR";
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const canDedupe = method === "GET" && !url.includes("refresh=true") && !init?.signal;
  if (canDedupe) {
    const existing = _inFlightGets.get(url);
    if (existing) return existing as Promise<T>;
  }

  const run = async (): Promise<T> => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const err = new ApiError("You appear to be offline. Check your internet connection.", 0, {
        errorCode: "OFFLINE",
      });
      emitErpHealth({ status: "offline", error: err });
      throw err;
    }

    beginInFlight();
    try {
    let res: Response;
    try {
      res = await fetch(url, {
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
        ...init,
      });
    } catch {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        const err = new ApiError("You appear to be offline. Check your internet connection.", 0, {
          errorCode: "OFFLINE",
        });
        emitErpHealth({ status: "offline", error: err });
        throw err;
      }
      const probe = await probeKlerpHealth();
      if (probe && (probe.status === "down" || probe.status === "slow")) {
        const err = new ApiError(
          "Official KL ERP (newerp.kluniversity.in) is currently slow or not responding.",
          503,
          { errorCode: "KLERP_UNAVAILABLE", source: "official_klerp", latencyMs: probe.latency_ms }
        );
        emitErpHealth({ status: "down", latencyMs: probe.latency_ms, error: err });
        throw err;
      }
      const err = new ApiError(
        "Unable to reach EasyKLERP right now. Please try again in a moment.",
        0,
        { errorCode: "EASYKLERP_UNREACHABLE" }
      );
      emitErpHealth({ error: err });
      throw err;
    }

    const latHeader = res.headers?.get?.("X-KLERP-Latency-Ms");
    const headerLatency = latHeader ? Number(latHeader) : undefined;
    if (res.ok && headerLatency !== undefined && !Number.isNaN(headerLatency)) {
      if (headerLatency > 4000) {
        emitErpHealth({ status: "slow", latencyMs: headerLatency, error: null });
      } else if (headerLatency < 3000) {
        emitErpHealth({ status: "ok", latencyMs: headerLatency, error: null });
      }
    }

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      if (data?.error_code === "KLERP_TIMEOUT") {
        const err = new ApiError(
          data.detail || "Official KL ERP (newerp.kluniversity.in) is taking too long to respond.",
          res.status,
          {
            errorCode: "KLERP_TIMEOUT",
            source: "official_klerp",
            latencyMs: data.latency_ms,
            retryAfterS: data.retry_after_s,
          }
        );
        emitErpHealth({
          status: "down",
          latencyMs: data.latency_ms,
          retryAfterS: data.retry_after_s,
          error: err,
        });
        throw err;
      }

      if (data?.error_code === "KLERP_UNAVAILABLE") {
        const err = new ApiError(
          data.detail || "Official KL ERP (newerp.kluniversity.in) is currently slow or not responding.",
          res.status,
          {
            errorCode: "KLERP_UNAVAILABLE",
            source: "official_klerp",
            latencyMs: data.latency_ms,
            retryAfterS: data.retry_after_s,
            circuitOpen: data.circuit_open,
          }
        );
        emitErpHealth({
          status: "down",
          latencyMs: data.latency_ms,
          retryAfterS: data.retry_after_s,
          error: err,
        });
        throw err;
      }

      // Unstructured edge 502/503/504 -> self-diagnose via /api/health/klerp
      if ((res.status === 502 || res.status === 503 || res.status === 504) && !data?.error_code) {
        const probe = await probeKlerpHealth();
        if (probe && (probe.status === "down" || probe.status === "slow")) {
          const err = new ApiError(
            "Official KL ERP (newerp.kluniversity.in) is currently slow or not responding.",
            res.status,
            { errorCode: "KLERP_UNAVAILABLE", source: "official_klerp", latencyMs: probe.latency_ms }
          );
          emitErpHealth({ status: "down", latencyMs: probe.latency_ms, error: err });
          throw err;
        }
        const err = new ApiError(
          data?.detail || "Unable to reach EasyKLERP right now. Please try again in a moment.",
          res.status,
          { errorCode: "EASYKLERP_UNREACHABLE" }
        );
        emitErpHealth({ error: err });
        throw err;
      }

      const detail = data?.detail || `Request failed (${res.status})`;
      throw new ApiError(detail, res.status, {
        errorCode: inferAuthErrorCode(res.status, detail),
      });
    }

    // A 200 without JSON is not our API (a proxy, captive portal or app shell answered)
    if (data === null || typeof data !== "object") {
      const err = new ApiError(
        "EasyKLERP sent an answer that could not be read. Please try again.",
        res.status,
        { errorCode: "EASYKLERP_UNREACHABLE" }
      );
      emitErpHealth({ error: err });
      throw err;
    }

      return data as T;
    } finally {
      endInFlight();
    }
  };

  if (!canDedupe) {
    return run();
  }
  const promise = run().finally(() => {
    if (_inFlightGets.get(url) === promise) _inFlightGets.delete(url);
  });
  _inFlightGets.set(url, promise);
  return promise;
}

export const api = {
  healthKlerp: (force = false) => probeKlerpHealth(force),
  getSavedCreds: () =>
    import.meta.env.PROD
      ? Promise.resolve({ available: false, username: null })
      : fetchJson<{ available: boolean; username: string | null }>("/api/auth/saved-creds"),

  initAuth: () =>
    fetchJson<{ captcha_image: string; ocr_available: boolean }>("/api/auth/init"),

  login: (payload: {
    username?: string;
    password?: string;
    captcha?: string;
    auto_solve_captcha: boolean;
    remember_me: boolean;
    use_saved_creds?: boolean;
    /** Sign in with the details this browser keeps encrypted. */
    use_remembered?: boolean;
  }) =>
    fetchJson<{ authenticated: boolean; username: string; auto_relogin_enabled: boolean }>(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify(payload) }
    ),

  logout: () => fetchJson<{ authenticated: boolean }>("/api/auth/logout", { method: "POST" }),

  status: () =>
    fetchJson<{
      authenticated: boolean;
      username: string | null;
      remembered_username?: string | null;
      auto_relogin_enabled: boolean;
    }>("/api/auth/status"),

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

  crtAttendance: async (
    demo: boolean,
    opts?: { knownCount?: number; crtPath?: string; refresh?: boolean }
  ): Promise<CrtAttendanceResponse> => {
    if (demo) {
      return { registered: false };
    }
    const params = new URLSearchParams();
    if (typeof opts?.knownCount === "number" && opts.knownCount > 0 && !opts.refresh) {
      params.set("known_count", String(opts.knownCount));
    }
    if (opts?.crtPath) params.set("crt_path", opts.crtPath);
    if (opts?.refresh) params.set("refresh", "true");
    const qs = params.toString();
    return fetchJson<CrtAttendanceResponse>(qs ? `/api/crt/attendance?${qs}` : "/api/crt/attendance");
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
    if (demo) return getDemoExams(yearId, semId);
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
      return DEMO_QP_COURSES[`${yearId}-${semId}`] || [];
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
      const course = (DEMO_QP_COURSES[`${yearId}-${semId}`] || []).find((c) => c.id === courseId);
      return {
        ...DEMO_QP_LIST,
        ...(course && { course_code: course.code, course_name: course.name }),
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

  /** The marks come back in the order of `items`, with null for each course that could not be loaded. */
  cgpaMarks: async (items: { detail_url?: string | null }[], demo = false): Promise<CgpaMarksResponse> => {
    if (demo) {
      const marks: ConsolidateMarks = {
        internal_marks: 38,
        external_marks: 44,
        total_marks: 82,
        external_theory_marks: 24,
        external_theory_status: "P",
        external_labs_marks: 20,
        external_labs_status: "P",
      };
      return { synced_at: new Date().toISOString(), marks: items.map(() => marks) };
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

  feedbackPending: async (demo: boolean, refresh = false): Promise<FeedbackPendingResponse> => {
    if (demo) {
      return { synced_at: new Date().toISOString(), courses: [], total_pending: 0 };
    }
    return fetchJson<FeedbackPendingResponse>(
      refresh ? "/api/feedback/pending?refresh=true" : "/api/feedback/pending"
    );
  },

  feedbackForm: async (token: string, demo = false): Promise<FeedbackFormResponse> => {
    if (demo) {
      throw new ApiError("Feedback submission is disabled in demo mode.", 400);
    }
    const qs = new URLSearchParams({ token });
    return fetchJson<FeedbackFormResponse>(`/api/feedback/form?${qs.toString()}`);
  },

  feedbackSubmit: async (
    submitToken: string,
    answers: Record<string, string>,
    demo = false
  ): Promise<{ submitted: boolean }> => {
    if (demo) {
      throw new ApiError("Feedback submission is disabled in demo mode.", 400);
    }
    return fetchJson<{ submitted: boolean }>("/api/feedback/submit", {
      method: "POST",
      body: JSON.stringify({ submit_token: submitToken, answers }),
    });
  },
};
