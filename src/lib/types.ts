export type TcbrMode = "official" | "all_tcbr" | "raw";
/** "none" means no class has been counted yet, so there is no percentage to judge. */
export type AttendanceStatus = "safe" | "warn" | "danger" | "none";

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
  semester_number?: number;
  track_id?: string;
  track_label?: string;
  short_label?: string;
  active_calendar?: any;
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
  main_section?: string;
  assoc_section?: string;
  faculty_name?: string;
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
  /** True when a part could not be read, so the answer should not be saved. */
  partial?: boolean;
  subjects: AttendanceSubject[];
  options: TermOptionsBundle;
  has_crt_menu?: boolean;
  crt_attendance_path?: string;
}

export type CrtDayPattern = "clean" | "full_day_absent" | "late_arrival" | "walkout";
export type CrtRemovalRisk = "none" | "low" | "high";

export interface CrtAttendanceDay {
  day_number: number;
  morning: ("P" | "A")[];
  afternoon: ("P" | "A")[];
  pattern: CrtDayPattern;
  removal_risk: CrtRemovalRisk;
  in_progress: boolean;
}

export interface CrtAttendanceResponse {
  synced_at?: string;
  registered: boolean;
  unchanged?: boolean;
  present_hours?: number;
  absent_hours?: number;
  total_hours?: number;
  percentage?: number;
  total_days?: number;
  walkout_days?: number;
  low_risk_absent_days?: number;
  overall_removal_risk?: "low" | "high";
  days?: CrtAttendanceDay[];
}

export interface TodayHourStatus {
  hour: number;
  status: string;
}

export interface TodayAttendanceStatusResponse {
  date: string;
  checked_at: string;
  /** null when the register of that class could not be read. */
  statuses: Record<string, TodayHourStatus[] | null>;
}

export interface CoMark {
  co: string;
  marks: number;
}

export interface InternalComponent {
  name: string;
  /** False until marks are uploaded. A posted 0 is a real 0. */
  posted: boolean;
  absent: boolean;
  /** True when the ERP page with this component's marks could not be read. */
  load_failed?: boolean;
  max_marks: number;
  weight: number;
  total_marks: number;
  weighted_marks: number;
  co_breakdown: CoMark[];
  source?: "erp" | "handout" | "inferred" | "estimated";
  max_marks_source?: "erp" | "handout" | "inferred" | "estimated";
  weightage_source?: "erp" | "handout" | "inferred" | "estimated";
}

export interface HandoutEvalComponent {
  name: string;
  category: "internal" | "external";
  weightage: number;
  max_marks: number;
  co_max?: Record<string, number>;
}

export interface HandoutEvaluationPlan {
  internal_max: number;
  external_max: number;
  components: HandoutEvalComponent[];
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
  department?: string;
  handout_url: string;
  credits?: number | null;
  handout_summary?: string[];
  handout_detail?: HandoutDetail;
  components: InternalComponent[];
  evaluation_plan?: HandoutEvaluationPlan;
  /** Weighted marks of the components posted so far. */
  total_weighted: number;
  /** Weight of the components posted so far. */
  posted_weight: number;
  max_weighted: number;
  /** Rounded up like the ERP does; null while nothing is posted. */
  internal_marks: number | null;
}

export interface CoursesResponse {
  synced_at: string;
  partial?: boolean;
  courses: CourseItem[];
}

export interface BookletQuestion {
  question_no: string;
  max_marks: number;
  obtained_marks: number | null;
  not_attempted: boolean;
  remarks: string;
  evaluator_name?: string;
  evaluator_uniid?: string;
}

export interface BookletSummary {
  total_obtained: number;
  attempted_max: number;
  paper_max: number;
  attempted_count: number;
  not_attempted_count: number;
  remarks_count: number;
}

export interface BookletResponse {
  title: string;
  student_name: string;
  pdf_url?: string;
  pdf_proxy_url?: string;
  questions: BookletQuestion[];
  summary: BookletSummary;
}

export interface AnswerScriptItem {
  course_code?: string;
  course_name?: string;
  academic_year?: string;
  semester?: string;
  study_year?: string;
  type?: string;
  exam?: string;
  eval_no?: string;
  booklet_url?: string;
  revaluation_available?: boolean;
  revaluation_url?: string;
  [key: string]: any;
}

export interface ConsolidateMarks {
  internal_marks?: number | null;
  external_marks?: number | null;
  total_marks?: number | null;
  external_theory_marks?: number | null;
  external_theory_status?: string | null;
  external_labs_marks?: number | null;
  external_labs_status?: string | null;
}

export interface EndResultsSummary {
  registered_credits?: number | null;
  obtained_credits?: number | null;
  cumulative_points?: number | null;
  sgpa?: number | null;
}

export interface EndResultItem extends ConsolidateMarks {
  course_code?: string;
  course_name?: string;
  grade?: string;
  grade_point?: string;
  credits?: string;
  promotion?: string;
  academic_year?: string;
  semester?: string;
  uni_id?: string;
  student_name?: string;
  detail_url?: string | null;
  [key: string]: any;
}

export type ExamPart = "end_results" | "seating" | "answer_scripts" | "online_exams";

export interface ExamsResponse {
  synced_at: string;
  partial?: boolean;
  /** Parts the ERP did not return this time. */
  failed_parts?: ExamPart[];
  end_results: EndResultItem[];
  /** The ERP's own words when it lists no results for the term. */
  end_results_message?: string;
  end_results_summary?: EndResultsSummary;
  end_results_options?: {
    academic_years: QpOptionItem[];
    semesters: QpOptionItem[];
    selected_year?: string;
    selected_sem?: string;
  };
  seating: Record<string, string>[];
  answer_scripts: AnswerScriptItem[];
  online_exams: Record<string, string>[];
}

export interface QpOptionItem {
  id: string;
  label: string;
}

export interface QpOptionsResponse {
  synced_at: string;
  sprofile_id: string;
  academic_years: QpOptionItem[];
  semesters: QpOptionItem[];
  exam_types: QpOptionItem[];
}

export interface QpCourseItem {
  id: string;
  code: string;
  name: string;
  label: string;
}

export interface QpComponentItem {
  exam: string;
  type: string;
  mode: string;
  set_no: number | null;
  assigned: boolean;
  question_codes: string[];
  raw_questions_label: string;
  qp_url: string | null;
}

export interface QpListResponse {
  synced_at: string;
  course_code: string;
  course_name: string;
  components: QpComponentItem[];
}

export interface QpQuestionItem {
  q_no: string;
  marks: number;
  co: string;
  co_btl: string;
  coi_btl: string;
  plain_text: string;
  html_content: string;
}

/** Papers uploaded as a PDF only carry `pdf_url`. */
export interface QpPaperResponse {
  title?: string;
  degree?: string;
  academic_year?: string;
  course_code?: string;
  course_name?: string;
  set_no?: number | null;
  time?: string;
  max_marks?: number;
  instructions?: string;
  total_questions?: number;
  questions: QpQuestionItem[];
  pdf_url?: string;
}

export interface FeeStructureTable {
  title: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface FeesResponse {
  synced_at: string;
  partial?: boolean;
  payments: Record<string, string>[];
  /** What is still to pay, by kind of fee. */
  dues?: Record<string, string>;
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
  load_failed?: boolean;
  fields: Record<string, string>;
  tables: { headers: string[]; rows: Record<string, string>[] }[];
}

export interface ProfileResponse {
  synced_at: string;
  partial?: boolean;
  summary: ProfileSummary;
  tabs: Record<string, ProfileTabSection>;
  tab_order: string[];
}

export interface TimetableSlot {
  period_start: number;
  period_end: number;
  periods?: number;
  start_time: string;
  end_time: string;
  course_code: string;
  course_name?: string;
  label: string;
  room: string;
  ltps?: "L" | "T" | "P" | "S" | string;
  section?: string;
  assoc_section?: string;
  faculty_name?: string;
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

export interface CgpaCourseRow extends ConsolidateMarks {
  course_code: string;
  course_name: string;
  term: string;
  term_label?: string;
  academic_year?: string;
  sem_type?: "Odd" | "Even" | "Summer" | "Other";
  term_sort_key?: number;
  credits: number;
  grade: string;
  grade_points: number;
  detail_url?: string | null;
}

export interface CgpaSemesterSummary {
  term_label: string;
  academic_year: string;
  sem_type: "Odd" | "Even" | "Summer" | "Other";
  term_sort_key: number;
  course_count: number;
  credits: number;
  sgpa: number;
}

export interface CgpaResponse {
  synced_at: string;
  partial?: boolean;
  overall_cgpa: number;
  /** Credits of courses with a published result. */
  total_credits: number;
  registered_credits?: number;
  obtained_credits?: number;
  /** Courses taken whose result is not out yet. */
  awaiting_credits?: number;
  awaiting_courses?: string[];
  trend: CgpaTrendPoint[];
  semester_summaries?: CgpaSemesterSummary[];
  courses: CgpaCourseRow[];
}

export interface CgpaMarksResponse {
  synced_at: string;
  marks: (ConsolidateMarks | null)[];
}

export interface CounsellingResponse {
  synced_at: string;
  partial?: boolean;
  counselor?: { name: string; department: string; email: string; cabin: string };
  entries: Record<string, string>[];
}

export interface HallticketTerm {
  id: string;
  label: string;
  year_id: string;
  sem_id: string;
  study_year: string;
}

export interface HallticketResponse {
  synced_at: string;
  published: boolean;
  message: string;
  student_info?: string;
  exams: Record<string, string>[];
  /** True when the ERP answers with a PDF to download. */
  has_file?: boolean;
  /** The terms the ERP can print a hall ticket for. */
  terms?: HallticketTerm[];
}

export interface BootstrapResponse {
  synced_at: string;
  detected_on_date?: string;
  relogged?: boolean;
  fallback_notice?: string | null;
  /** True when a part could not be read, so the answer should not be saved. */
  partial?: boolean;
  profile_summary: ProfileSummary;
  defaults: TermDefaults;
  options: TermOptionsBundle;
  attendance: {
    subjects: AttendanceSubject[];
    options: TermOptionsBundle;
    has_crt_menu?: boolean;
    crt_attendance_path?: string;
  };
  timetable: { weekly: Record<string, TimetableSlot[]>; today_day: string; today: TimetableSlot[] };
}

export interface LibraryBookItem {
  title: string;
  author: string;
  accession_no: string;
  issue_date: string;
  due_date: string;
  status: "Active" | "Due Soon" | "Overdue" | "Returned" | string;
  fine_inr: number;
}

export interface LibraryNodueItem {
  department: string;
  status: "Cleared" | "Pending" | string;
  remarks: string;
  dues_inr: number;
}

export interface LibraryResponse {
  synced_at: string;
  partial?: boolean;
  summary: {
    issued_count: number;
    overdue_count: number;
    /** null when the ERP did not say. */
    library_fine_inr: number | null;
    total_fine_inr: number;
    /** null when the ERP did not say. */
    nodue_cleared: boolean | null;
  };
  issued_books: LibraryBookItem[];
  history: LibraryBookItem[];
  nodue: LibraryNodueItem[];
}

export interface FeedbackComponentItem {
  item_id: string;
  component: string;
  section: string;
  assoc_section?: string;
  faculty_name: string;
  form_token: string | null;
  submitted?: boolean;
}

export interface FeedbackCourseGroup {
  course_code: string;
  course_name: string;
  academic_year?: string;
  semester?: string;
  components: FeedbackComponentItem[];
}

export interface FeedbackPendingResponse {
  synced_at?: string;
  partial?: boolean;
  courses: FeedbackCourseGroup[];
  total_pending: number;
  total_count?: number;
  submitted_count?: number;
}

export interface FeedbackQuestionOption {
  value: string;
  label: string;
}

export interface FeedbackQuestion {
  index: number;
  name: string;
  number: number;
  text: string;
  required: boolean;
  options: FeedbackQuestionOption[];
}

export interface FeedbackFormResponse {
  submit_token: string;
  course_code: string;
  component: string;
  faculty_name: string;
  questions: FeedbackQuestion[];
}

export type NavRoute =
  | "dashboard"
  | "attendance"
  | "courses"
  | "exams"
  | "fees"
  | "library"
  | "profile"
  | "timetable"
  | "cgpa"
  | "counselling"
  | "hallticket"
  | "feedback";
