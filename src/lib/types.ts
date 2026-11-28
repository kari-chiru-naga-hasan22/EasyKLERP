export type TcbrMode = "official" | "all_tcbr" | "raw";
export type AttendanceStatus = "safe" | "warn" | "danger";

export interface TermOption {
  id: string;
  label: string;
}

export interface TermDefaults {
  academic_year_id: string;
  academic_year_label: string;
  semester_id: string;
  semester_label: string;
  study_year: number;
  semester_number: number;
}

export interface TermOptionsBundle {
  academic_years: TermOption[];
  semesters: TermOption[];
}

export interface AttendanceComponent {
  course_code: string;
  course_name: string;
  ltps: "L" | "T" | "P" | "S" | string;
  weight: number;
  section: string;
  academic_year: string;
  semester: string;
  fr_date: "Y" | "N" | string;
  conducted: number;
  attended: number;
  absent: number;
  tcbr: number;
  portal_component_pct: number;
  register_url?: string;
}

export interface BunkRecovery {
  skippable: number;
  recover: number;
}

export interface SubjectModeMetrics {
  weighted_attended: number;
  weighted_conducted: number;
  effective_conducted: number;
  attended: number;
  absent: number;
  tcbr: number;
  raw_percentage: number;
  percentage: number;
  status: AttendanceStatus;
  bunk_85: Record<string, BunkRecovery>;
  bunk_75: Record<string, BunkRecovery>;
}

export interface AttendanceSubject {
  course_code: string;
  course_name: string;
  academic_year: string;
  semester: string;
  components: AttendanceComponent[];
  modes: Record<TcbrMode, SubjectModeMetrics>;
}

export interface AttendanceResponse {
  synced_at: string;
  subjects: AttendanceSubject[];
  options: TermOptionsBundle;
}

export interface CoMark {
  co: string;
  marks: number;
}

export interface InternalComponent {
  name: string;
  max_marks: number;
  weight: number;
  total_marks: number;
  weighted_marks: number;
  co_breakdown: CoMark[];
}

export interface CourseOutcome {
  co: string;
  description: string;
  btl: string;
}

export interface HandoutDetail {
  title: string;
  code: string;
  ltps: string;
  credits: string;
  coordinator: string;
  prerequisite: string;
  instructors: string;
  syllabus: string;
  course_outcomes: CourseOutcome[];
}

export interface CourseItem {
  course_code: string;
  course_name: string;
  faculty: string;
  handout_url: string;
  handout_summary?: string[];
  handout_detail?: HandoutDetail;
  components: InternalComponent[];
  total_weighted: number;
  max_weighted: number;
}

export interface CoursesResponse {
  synced_at: string;
  courses: CourseItem[];
}

export interface ExamsResponse {
  synced_at: string;
  end_results: Record<string, string>[];
  seating: Record<string, string>[];
  answer_scripts: Record<string, string>[];
  online_exams: Record<string, string>[];
}

export interface FeeStructureTable {
  title: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface FeesResponse {
  synced_at: string;
  payments: Record<string, string>[];
  sem_fee_structure: FeeStructureTable[];
}

export interface FeeCatalogItem {
  category: string;
  item: string;
  price: number | null;
  raw: string;
}

export interface FeeCatalogResponse {
  synced_at: string;
  catalog: FeeCatalogItem[];
  categories: string[];
}

export interface ProfileSummary {
  name: string;
  university_id: string;
  admission_date: string;
  dob: string;
  blood_group: string;
  email: string;
  height: string;
  weight: string;
  regulation: string;
  program: string;
  photo_url?: string;
  fields: Record<string, string>;
}

export interface ProfileTabSection {
  fields: Record<string, string>;
  tables: { headers: string[]; rows: Record<string, string>[] }[];
}

export interface ProfileResponse {
  synced_at: string;
  summary: ProfileSummary;
  tabs: Record<string, ProfileTabSection>;
  tab_order: string[];
}

export interface TimetableSlot {
  period_start: number;
  period_end: number;
  start_time: string;
  end_time: string;
  course_code: string;
  course_name?: string;
  label: string;
  room: string;
}

export interface TimetableResponse {
  synced_at: string;
  weekly: Record<string, TimetableSlot[]>;
  today_day: string;
  today: TimetableSlot[];
}

export interface CgpaTrendPoint {
  term: string;
  credits: number;
  sgpa: number;
  cgpa: number;
}

export interface CgpaCourseRow {
  course_code: string;
  course_name: string;
  term: string;
  credits: number;
  grade: string;
  grade_points: number;
}

export interface CgpaResponse {
  synced_at: string;
  overall_cgpa: number;
  total_credits: number;
  trend: CgpaTrendPoint[];
  courses: CgpaCourseRow[];
}

export interface CounsellingResponse {
  synced_at: string;
  counselor?: { name: string; department: string; email: string; cabin: string };
  entries: Record<string, string>[];
}

export interface HallticketResponse {
  synced_at: string;
  published: boolean;
  message: string;
  student_info?: string;
  exams: Record<string, string>[];
  options?: TermOptionsBundle;
}

export interface BootstrapResponse {
  synced_at: string;
  relogged?: boolean;
  profile_summary: ProfileSummary;
  defaults: TermDefaults;
  options: TermOptionsBundle;
  attendance: { subjects: AttendanceSubject[]; options: TermOptionsBundle };
  timetable: { weekly: Record<string, TimetableSlot[]>; today_day: string; today: TimetableSlot[] };
}

export type NavRoute =
  | "dashboard"
  | "attendance"
  | "courses"
  | "exams"
  | "fees"
  | "profile"
  | "timetable"
  | "cgpa"
  | "counselling"
  | "hallticket";
