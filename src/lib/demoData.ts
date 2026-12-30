import { calculateSubjectModeMetrics } from "./attendanceMath";
import { getIstDateParts, getSlotTimeRange } from "./periodTimings";
import { addDaysIso, getIstTodayIso } from "./semesterEngine";
import type {
  AnswerScriptItem,
  AttendanceComponent,
  AttendanceSubject,
  BookletResponse,
  BootstrapResponse,
  CgpaCourseRow,
  CgpaResponse,
  CounsellingResponse,
  CourseItem,
  CoursesResponse,
  ExamsResponse,
  FeeCatalogResponse,
  FeesResponse,
  HallticketResponse,
  InternalComponent,
  LibraryResponse,
  ProfileResponse,
  TimetableResponse,
} from "./types";

const NOW = new Date().toISOString();

/** A day counted from today and never a Sunday, so the demo always looks like the middle of a term. */
function demoIso(offset: number): string {
  const iso = addDaysIso(getIstTodayIso(), offset);
  return new Date(`${iso}T00:00:00Z`).getUTCDay() === 0 ? addDaysIso(iso, 1) : iso;
}
const demoDate = (offset: number): string => demoIso(offset).split("-").reverse().join("-");

function buildSubject(
  code: string,
  name: string,
  year: string,
  sem: string,
  rows: Omit<AttendanceComponent, "course_code" | "course_name" | "academic_year" | "semester" | "weight">[]
): AttendanceSubject {
  const weightMap: Record<string, number> = { L: 100, T: 100, P: 50, S: 25 };
  const components: AttendanceComponent[] = rows.map((r) => ({
    ...r,
    course_code: code,
    course_name: name,
    academic_year: year,
    semester: sem,
    weight: weightMap[r.ltps] ?? 100,
  }));
  return {
    course_code: code,
    course_name: name,
    academic_year: year,
    semester: sem,
    components,
    modes: {
      official: calculateSubjectModeMetrics(components, "official"),
      all_tcbr: calculateSubjectModeMetrics(components, "all_tcbr"),
      raw: calculateSubjectModeMetrics(components, "raw"),
    },
  };
}

export const DEMO_OPTIONS = {
  academic_years: [
    { id: "14", label: "2024-2025" },
    { id: "15", label: "2025-2026" },
    { id: "16", label: "2026-2027" },
  ],
  semesters: [
    { id: "1", label: "Odd Sem" },
    { id: "2", label: "Even Sem" },
    { id: "3", label: "Summer Term" },
  ],
};

export const DEMO_SUBJECTS_CURRENT: AttendanceSubject[] = [
  buildSubject("24EC2229F", "WIRELESS SENSOR NETWORKS", "2026-2027", "Odd Sem", [
    { ltps: "L", section: "S-50-MA", fr_date: "Y", conducted: 26, attended: 20, absent: 0, tcbr: 6, portal_component_pct: 100 },
    { ltps: "P", section: "S-50-B", fr_date: "Y", conducted: 22, attended: 16, absent: 0, tcbr: 6, portal_component_pct: 100 },
  ]),
  buildSubject("24EC3112", "DISCRETE TIME SIGNAL PROCESSING", "2026-2027", "Odd Sem", [
    { ltps: "L", section: "S-52-MA", fr_date: "Y", conducted: 33, attended: 21, absent: 3, tcbr: 9, portal_component_pct: 88 },
    { ltps: "P", section: "S-52-B", fr_date: "Y", conducted: 30, attended: 20, absent: 4, tcbr: 6, portal_component_pct: 84 },
  ]),
  buildSubject("24SC2006", "OBJECT ORIENTED PROGRAMMING", "2026-2027", "Odd Sem", [
    { ltps: "L", section: "S-59-MA", fr_date: "Y", conducted: 38, attended: 29, absent: 2, tcbr: 7, portal_component_pct: 94 },
    { ltps: "P", section: "S-59-B", fr_date: "N", conducted: 28, attended: 22, absent: 0, tcbr: 6, portal_component_pct: 79 },
    { ltps: "S", section: "S-59-B", fr_date: "N", conducted: 20, attended: 14, absent: 2, tcbr: 4, portal_component_pct: 70 },
  ]),
  buildSubject("24EDS3101A", "ADVANCED EMBEDDED SYSTEMS", "2026-2027", "Odd Sem", [
    { ltps: "L", section: "S-52-MA", fr_date: "Y", conducted: 50, attended: 36, absent: 2, tcbr: 12, portal_component_pct: 95 },
    { ltps: "T", section: "S-52-MA", fr_date: "Y", conducted: 14, attended: 10, absent: 1, tcbr: 3, portal_component_pct: 91 },
    { ltps: "P", section: "S-52-B", fr_date: "Y", conducted: 30, attended: 18, absent: 6, tcbr: 6, portal_component_pct: 75 },
  ]),
  buildSubject("24SDEC06", "EMBEDDED DESIGN", "2026-2027", "Odd Sem", [
    { ltps: "L", section: "S-50-MA", fr_date: "Y", conducted: 14, attended: 11, absent: 0, tcbr: 3, portal_component_pct: 100 },
    { ltps: "S", section: "S-50-B", fr_date: "Y", conducted: 50, attended: 34, absent: 6, tcbr: 10, portal_component_pct: 85 },
  ]),
  buildSubject("24CS03EF", "VISUAL PROGRAMMING", "2026-2027", "Odd Sem", [
    { ltps: "L", section: "S-51-MA", fr_date: "Y", conducted: 39, attended: 28, absent: 2, tcbr: 9, portal_component_pct: 94 },
    { ltps: "P", section: "S-51-C", fr_date: "N", conducted: 28, attended: 18, absent: 4, tcbr: 6, portal_component_pct: 65 },
  ]),
  buildSubject("24CC3026", "EMBEDDED SYSTEM APPLICATION & IOT PROGRAMMING - L1", "2026-2027", "Odd Sem", [
    { ltps: "S", section: "S-52-MA", fr_date: "N", conducted: 30, attended: 21, absent: 5, tcbr: 4, portal_component_pct: 70 },
  ]),
];

export const DEMO_TIMETABLE: TimetableResponse = {
  synced_at: NOW,
  today_day: "MON",
  today: [
    { period_start: 1, period_end: 2, periods: 2, start_time: "07:10", end_time: "08:50", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006-L-S59", room: "C-408", ltps: "L", section: "S-59", assoc_section: "MA" },
    { period_start: 3, period_end: 4, periods: 2, start_time: "09:20", end_time: "11:00", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A-P-S52", room: "R-204 Lab", ltps: "P", section: "S-52", assoc_section: "A" },
    { period_start: 5, period_end: 5, periods: 1, start_time: "11:10", end_time: "12:00", course_code: "24EC2229F", course_name: "Wireless Sensor Networks", label: "24EC2229F-L-S50", room: "C-312", ltps: "L", section: "S-50", assoc_section: "MA" },
    { period_start: 7, period_end: 8, periods: 2, start_time: "13:00", end_time: "14:40", course_code: "24CS03EF", course_name: "Visual Programming", label: "24CS03EF-P-S51", room: "M-105 Lab", ltps: "P", section: "S-51", assoc_section: "B" },
  ],
  weekly: {
    MON: [
      { period_start: 1, period_end: 2, periods: 2, start_time: "07:10", end_time: "08:50", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006 (L)", room: "C-408", ltps: "L", section: "S-59", assoc_section: "MA" },
      { period_start: 3, period_end: 4, periods: 2, start_time: "09:20", end_time: "11:00", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A (P)", room: "R-204", ltps: "P", section: "S-52", assoc_section: "A" },
      { period_start: 5, period_end: 5, periods: 1, start_time: "11:10", end_time: "12:00", course_code: "24EC2229F", course_name: "Wireless Sensor Networks", label: "24EC2229F (L)", room: "C-312", ltps: "L", section: "S-50", assoc_section: "MA" },
      { period_start: 7, period_end: 8, periods: 2, start_time: "13:00", end_time: "14:40", course_code: "24CS03EF", course_name: "Visual Programming", label: "24CS03EF (P)", room: "M-105", ltps: "P", section: "S-51", assoc_section: "B" },
    ],
    TUE: [
      { period_start: 2, period_end: 3, periods: 2, start_time: "08:00", end_time: "10:10", course_code: "24EC3112", course_name: "Discrete Time Signal Processing", label: "24EC3112 (L)", room: "C-214", ltps: "L", section: "S-52" },
      { period_start: 4, period_end: 5, periods: 2, start_time: "10:10", end_time: "12:00", course_code: "24SDEC06", course_name: "Embedded Design", label: "24SDEC06 (S)", room: "R-302", ltps: "S", section: "S-51" },
      { period_start: 7, period_end: 8, periods: 2, start_time: "13:00", end_time: "14:40", course_code: "24CC3026", course_name: "IoT Programming - L1", label: "24CC3026 (S)", room: "L-108", ltps: "S", section: "S-51" },
    ],
    WED: [
      { period_start: 1, period_end: 2, periods: 2, start_time: "07:10", end_time: "08:50", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A (L)", room: "C-402", ltps: "L", section: "S-52" },
      { period_start: 3, period_end: 4, periods: 2, start_time: "09:20", end_time: "11:00", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006 (P)", room: "C-109 Lab", ltps: "P", section: "S-59" },
      { period_start: 6, period_end: 7, periods: 2, start_time: "12:00", end_time: "13:50", course_code: "24EC2229F", course_name: "Wireless Sensor Networks", label: "24EC2229F (P)", room: "R-110 Lab", ltps: "P", section: "S-50" },
    ],
    THU: [
      { period_start: 1, period_end: 2, periods: 2, start_time: "07:10", end_time: "08:50", course_code: "24CS03EF", course_name: "Visual Programming", label: "24CS03EF (L)", room: "C-410", ltps: "L", section: "S-51" },
      { period_start: 4, period_end: 5, periods: 2, start_time: "10:10", end_time: "12:00", course_code: "24EC3112", course_name: "Discrete Time Signal Processing", label: "24EC3112 (P)", room: "R-209 Lab", ltps: "P", section: "S-52" },
      { period_start: 7, period_end: 8, periods: 2, start_time: "13:00", end_time: "14:40", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A (T)", room: "C-304", ltps: "T", section: "S-52" },
    ],
    FRI: [
      { period_start: 2, period_end: 3, periods: 2, start_time: "08:00", end_time: "10:10", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006 (S)", room: "M-201", ltps: "S" },
      { period_start: 5, period_end: 6, periods: 2, start_time: "11:10", end_time: "12:50", course_code: "24SDEC06", course_name: "Embedded Design", label: "24SDEC06 (L)", room: "C-316", ltps: "L" },
    ],
    SAT: [
      { period_start: 2, period_end: 4, periods: 3, start_time: "08:00", end_time: "11:00", course_code: "24CC3026", course_name: "IoT Programming - L1", label: "24CC3026 (S)", room: "L-108", ltps: "S" },
    ],
  },
};

export const DEMO_PROFILE: ProfileResponse = {
  synced_at: NOW,
  summary: {
    name: "AARAV REDDY K",
    university_id: "2400030104",
    admission_date: "19-08-2024",
    dob: "14-05-2006",
    blood_group: "O+",
    email: "2400030104@kluniversity.in",
    height: "175 cm",
    weight: "64 kg",
    regulation: "R24",
    program: "UG — B.Tech (Regular)",
    fields: {
      Campus: "KLVZA",
      Department: "Computer Science & Engineering",
      "Hostel Status": "Day Scholar",
    },
  },
  tab_order: [
    "Personal Information",
    "Address Details",
    "Contact Information",
    "Identity Information",
    "Dependents Details",
    "Qualification Details",
    "Publications",
    "Patents",
    "Activities",
    "Awards",
    "Advisors",
    "Discipline Issues",
    "Courses",
  ],
  tabs: {
    "Personal Information": {
      fields: {
        "First Name": "AARAV",
        "Middle Name": "REDDY",
        "Last Name": "K",
        Gender: "Male",
        "Father Name": "VENKATA SUBBA REDDY K",
        "Mother Name": "LAKSHMI DEVI K",
        "Marital Status": "Single",
        "Mother Tongue": "TELUGU",
        Nationality: "Indian",
        Campus: "KLVZA (Vaddeswaram)",
        "Admission Type": "Regular",
        "Hostel Status": "Day Scholar",
        "Major Degree": "B.Tech Regular - R24",
        "TC Status": "Not Issued",
      },
      tables: [],
    },
    "Address Details": {
      fields: {
        "Permanent Address": "H.No 4-12-88, Benz Circle, Vijayawada, Andhra Pradesh - 520010",
        "Communication Address": "H.No 4-12-88, Benz Circle, Vijayawada, Andhra Pradesh - 520010",
        District: "NTR District",
        State: "Andhra Pradesh",
      },
      tables: [],
    },
    "Contact Information": {
      fields: {
        "University Email": "2400030104@kluniversity.in",
        "Personal Email": "aarav.reddy.demo@gmail.com",
        "Student Mobile": "+91 98480 XXXXX",
        "Parent Mobile": "+91 98490 XXXXX",
      },
      tables: [],
    },
    "Identity Information": {
      fields: {
        "ABC ID (APAAR)": "8492-3910-4412",
        "University ID": "2400030104",
        "Library Barcode": "KL2400030104",
        "ID Card Status": "Active",
      },
      tables: [],
    },
    "Dependents Details": {
      fields: {
        "Guardian Name": "VENKATA SUBBA REDDY K",
        Relationship: "Father",
        Occupation: "Private Sector",
      },
      tables: [],
    },
    "Qualification Details": {
      fields: {},
      tables: [
        {
          headers: ["Level", "Board / Institution", "Year", "Percentage / CGPA"],
          rows: [
            { Level: "10th (SSC)", "Board / Institution": "Board of Secondary Education AP", Year: "2022", "Percentage / CGPA": "96.4%" },
            { Level: "12th (Intermediate)", "Board / Institution": "BIEAP — MPC", Year: "2024", "Percentage / CGPA": "94.8%" },
          ],
        },
      ],
    },
    Publications: { fields: { Status: "No journal or conference publications recorded yet." }, tables: [] },
    Patents: { fields: { Status: "No patents filed under university affiliation yet." }, tables: [] },
    Activities: {
      fields: {},
      tables: [
        {
          headers: ["Activity", "Category", "Role", "Academic Year"],
          rows: [
            { Activity: "KLU National AI & IoT Hackathon", Category: "Technical", Role: "Finalist", "Academic Year": "2026-2027" },
            { Activity: "IEEE Student Branch Chapter", Category: "Club", Role: "Core Member", "Academic Year": "2025-2026" },
          ],
        },
      ],
    },
    Awards: {
      fields: {},
      tables: [
        {
          headers: ["Award", "Issued By", "Date"],
          rows: [{ Award: "Merit Scholarship Tier-2", "Issued By": "KL University", Date: "2025-09-12" }],
        },
      ],
    },
    Advisors: {
      fields: {
        "Faculty Counsellor": "Dr. M V Sangameswar",
        Designation: "Professor — CSE",
        Cabin: "C-Block, Room 418",
        "Counsellor Email": "mvsangameswar@kluniversity.in",
      },
      tables: [],
    },
    "Discipline Issues": { fields: { Record: "Clean — Zero disciplinary issues on record." }, tables: [] },
    Courses: {
      fields: {},
      tables: [
        {
          headers: ["Code", "Course Title", "Term", "Status"],
          rows: DEMO_SUBJECTS_CURRENT.map((s) => ({
            Code: s.course_code,
            "Course Title": s.course_name,
            Term: `${s.academic_year} ${s.semester}`,
            Status: "Registered",
          })),
        },
      ],
    },
  },
};

export const DEMO_BOOTSTRAP: BootstrapResponse = {
  synced_at: NOW,
  profile_summary: DEMO_PROFILE.summary,
  defaults: {
    academic_year_id: "16",
    academic_year_label: "2026-2027",
    semester_id: "1",
    semester_label: "Odd Sem",
    study_year: 3,
    semester_number: 5,
    track_id: "ug_sem_y3_y4",
    track_label: "III & IV Year Regular (Y23/Y24)",
    short_label: "Y23/Y24 Regular",
    active_calendar: {
      termKey: "2026-2027|Odd Sem",
      trackId: "ug_sem_y3_y4",
      trackLabel: "III & IV Year Regular (Y23/Y24)",
      shortLabel: "Y23/Y24 Regular",
      academicYear: "2026-2027",
      semesterLabel: "Odd Sem",
      classworkStart: demoIso(-90),
      lastInstructionDay: demoIso(38),
      endExamsStart: demoIso(43),
      endExamsEnd: demoIso(56),
      holidays: [{ id: "demo_holiday", name: "Founder's Day", date: demoIso(9), enabled: true }],
      exclusions: [
        {
          id: "demo_insem2",
          name: "SEM IN-2 Exams",
          startDate: demoIso(20),
          endDate: demoIso(25),
          enabled: true,
          appliesTo: "all",
        },
      ],
    },
  },
  options: DEMO_OPTIONS,
  attendance: {
    subjects: DEMO_SUBJECTS_CURRENT,
    options: DEMO_OPTIONS,
  },
  timetable: {
    weekly: DEMO_TIMETABLE.weekly,
    today_day: DEMO_TIMETABLE.today_day,
    today: DEMO_TIMETABLE.today,
  },
};

type DemoComponent = Omit<InternalComponent, "posted" | "absent"> & { posted?: boolean };
type DemoCourse = Omit<
  CourseItem,
  "components" | "total_weighted" | "posted_weight" | "max_weighted" | "internal_marks"
> & { components: DemoComponent[] };

function completeCourse(course: DemoCourse): CourseItem {
  const components = course.components.map((c) => ({ absent: false, ...c, posted: c.posted ?? true }));
  const sum = (list: InternalComponent[], key: "weight" | "weighted_marks") =>
    Math.round(list.reduce((total, c) => total + c[key], 0) * 100) / 100;
  const posted = components.filter((c) => c.posted);
  const total = sum(posted, "weighted_marks");
  return {
    ...course,
    components,
    total_weighted: total,
    posted_weight: sum(posted, "weight"),
    max_weighted: sum(components, "weight"),
    internal_marks: posted.length > 0 ? Math.ceil(total) : null,
  };
}

export const DEMO_COURSES: CoursesResponse = {
  synced_at: NOW,
  courses: (
    [
    {
      course_code: "24SC2006",
      course_name: "OBJECT ORIENTED PROGRAMMING",
      faculty: "Dr. S. Ramesh Kumar",
      handout_url: "#demo-handout-oop",
      credits: 4.5,
      evaluation_plan: {
        internal_max: 60,
        external_max: 40,
        components: [
          { name: "In-Sem Exam 1", category: "internal", weightage: 15, max_marks: 50 },
          { name: "In-Sem Exam 2", category: "internal", weightage: 15, max_marks: 50 },
          { name: "Home Assignments", category: "internal", weightage: 10, max_marks: 40 },
          { name: "Lab Continuous Evaluation", category: "internal", weightage: 10, max_marks: 50 },
          { name: "Skill Quizzes", category: "internal", weightage: 10, max_marks: 25 },
          { name: "End-Sem Theory", category: "external", weightage: 24, max_marks: 100 },
          { name: "End-Sem Lab", category: "external", weightage: 16, max_marks: 50 },
        ],
      },
      handout_summary: [
        "CO1: Java fundamentals, classes, constructors, encapsulation, static & final keywords",
        "CO2: Inheritance, polymorphism, abstract classes, interfaces, exception handling",
        "CO3: Collections Framework, Generics, Lambda expressions, Streams & File I/O",
        "CO4: Multithreading, Synchronization, JDBC & GUI / Design Patterns",
      ],
      components: [
        { name: "Test 1 (In-Sem Exam 1)", max_marks: 50, weight: 15, total_marks: 43, weighted_marks: 12.9, co_breakdown: [{ co: "CO1", marks: 22 }, { co: "CO2", marks: 21 }] },
        { name: "Test 2 (In-Sem Exam 2)", max_marks: 50, weight: 15, total_marks: 41, weighted_marks: 12.3, co_breakdown: [{ co: "CO3", marks: 20 }, { co: "CO4", marks: 21 }] },
        { name: "Home Assignments (HA 1–4)", max_marks: 40, weight: 10, total_marks: 37, weighted_marks: 9.25, co_breakdown: [{ co: "CO1", marks: 9.5 }, { co: "CO2", marks: 9 }, { co: "CO3", marks: 9.5 }, { co: "CO4", marks: 9 }] },
        { name: "Lab Continuous Evaluation", max_marks: 50, weight: 10, total_marks: 44, weighted_marks: 8.8, co_breakdown: [] },
        { name: "Skill Quizzes & Micro-Project", max_marks: 25, weight: 10, total_marks: 15.6, weighted_marks: 6.25, co_breakdown: [] },
      ],
    },
    {
      course_code: "24EDS3101A",
      course_name: "ADVANCED EMBEDDED SYSTEMS",
      faculty: "Dr. K. Prasad Rao",
      handout_url: "#demo-handout-aes",
      credits: 4,
      handout_summary: [
        "CO1: ARM Cortex-M architecture, memory map, NVIC & exception handling",
        "CO2: Timers, PWM, ADC/DAC, DMA and peripheral bus interfaces (SPI, I2C, UART)",
        "CO3: FreeRTOS scheduling, tasks, semaphores, queues & deadlocks",
        "CO4: Low-power modes, watchdog timers & real-time hardware debugging",
      ],
      components: [
        { name: "In-Sem Exam 1", max_marks: 50, weight: 15, total_marks: 45, weighted_marks: 13.5, co_breakdown: [{ co: "CO1", marks: 23 }, { co: "CO2", marks: 22 }] },
        { name: "In-Sem Exam 2", max_marks: 50, weight: 15, total_marks: 44, weighted_marks: 13.2, co_breakdown: [{ co: "CO3", marks: 22 }, { co: "CO4", marks: 22 }] },
        { name: "Tutorials & Home Assignments", max_marks: 20, weight: 10, total_marks: 18, weighted_marks: 9.0, co_breakdown: [] },
        { name: "Embedded Lab Evaluation", max_marks: 50, weight: 20, total_marks: 41.25, weighted_marks: 16.5, co_breakdown: [] },
      ],
    },
    {
      course_code: "24CS03EF",
      course_name: "VISUAL PROGRAMMING",
      faculty: "Prof. N. Kavitha",
      handout_url: "#demo-handout-vp",
      credits: 3,
      handout_summary: [
        "CO1: C# language essentials, CLR, OOP in .NET, delegates & events",
        "CO2: LINQ, Entity Framework Core, ADO.NET & async/await data processing",
        "CO3: Clean Architecture, Dependency Injection & design patterns in .NET",
        "CO4: ASP.NET Core Web API, Razor/MVC, authentication & deployment",
      ],
      components: [
        { name: "In-Sem Exam 1", max_marks: 50, weight: 20, total_marks: 39, weighted_marks: 15.6, co_breakdown: [{ co: "CO1", marks: 20 }, { co: "CO2", marks: 19 }] },
        { name: "In-Sem Exam 2", max_marks: 50, weight: 20, total_marks: 38, weighted_marks: 15.2, co_breakdown: [{ co: "CO3", marks: 18 }, { co: "CO4", marks: 20 }] },
        { name: "Home Assignments & Lab", max_marks: 40, weight: 20, total_marks: 32, weighted_marks: 16.0, co_breakdown: [] },
      ],
    },
    {
      course_code: "24EC2229F",
      course_name: "WIRELESS SENSOR NETWORKS",
      faculty: "Dr. M. Srinivas",
      handout_url: "#demo-handout-wsn",
      credits: 2,
      handout_summary: [
        "CO1: WSN node hardware, sensing subsystems & energy models",
        "CO2: MAC protocols (S-MAC, B-MAC, IEEE 802.15.4) & duty cycling",
        "CO3: Routing protocols (LEACH, PEGASIS, AODV) & NS-2 simulation",
        "CO4: Localization, time synchronization & WSN security",
      ],
      components: [
        { name: "In-Sem Exam 1", max_marks: 50, weight: 20, total_marks: 46, weighted_marks: 18.4, co_breakdown: [{ co: "CO1", marks: 23 }, { co: "CO2", marks: 23 }] },
        { name: "In-Sem Exam 2", max_marks: 50, weight: 20, total_marks: 45, weighted_marks: 18.0, co_breakdown: [{ co: "CO3", marks: 22 }, { co: "CO4", marks: 23 }] },
        { name: "NS-2 Lab & Assignments", max_marks: 40, weight: 20, total_marks: 35.2, weighted_marks: 17.6, co_breakdown: [] },
      ],
    },
    {
      course_code: "24EC3112",
      course_name: "DISCRETE TIME SIGNAL PROCESSING",
      faculty: "Dr. P. Lakshmi Narayana",
      handout_url: "#demo-handout-dtsp",
      credits: 1.5,
      handout_summary: [
        "CO1: Discrete-time signals, LTI systems, convolution & Z-transform",
        "CO2: DFT, FFT algorithms (DIT/DIF) & spectral analysis",
        "CO3: IIR filter design (Butterworth, Chebyshev) & bilinear transform",
        "CO4: FIR filter design using windows & multirate signal processing",
      ],
      components: [
        { name: "In-Sem Exam 1", max_marks: 50, weight: 20, total_marks: 36, weighted_marks: 14.4, co_breakdown: [] },
        { name: "In-Sem Exam 2", max_marks: 50, weight: 20, total_marks: 38, weighted_marks: 15.2, co_breakdown: [] },
        { name: "MATLAB Lab & HA", posted: false, max_marks: 40, weight: 20, total_marks: 0, weighted_marks: 0, co_breakdown: [] },
      ],
    },
    {
      course_code: "24SDEC06",
      course_name: "EMBEDDED DESIGN",
      faculty: "Prof. R. Karthik",
      handout_url: "#demo-handout-ed",
      credits: 1,
      components: [
        { name: "Skill Continuous Evaluation", max_marks: 100, weight: 60, total_marks: 85, weighted_marks: 51.0, co_breakdown: [] },
      ],
    },
    {
      course_code: "24CC3026",
      course_name: "EMBEDDED SYSTEM APPLICATION & IOT PROGRAMMING - L1",
      faculty: "Dr. V. Anitha",
      handout_url: "#demo-handout-iot",
      credits: 0,
      components: [
        { name: "Mandatory Practicum", posted: false, max_marks: 100, weight: 60, total_marks: 0, weighted_marks: 0, co_breakdown: [] },
      ],
    },
    ] as DemoCourse[]
  ).map(completeCourse),
};

const GRADE_POINTS: Record<string, number> = { O: 10, "A+": 9, A: 8, "B+": 7, B: 6, P: 0 };

/** Year id, semester id, code, name, credits, grade, internal, external theory, external lab. */
const DEMO_RESULTS: [string, string, string, string, number, string, number | null, number | null, number | null][] = [
  ["14", "1", "24MT1101", "LINEAR ALGEBRA AND CALCULUS", 4, "A", 47, 28, null],
  ["14", "1", "24CS1101", "PROBLEM SOLVING WITH C", 4, "O", 52, 20, 19],
  ["14", "1", "24PH1101", "ENGINEERING PHYSICS", 4, "A", 45, 31, null],
  ["14", "1", "24EE1101", "BASIC ELECTRICAL ENGINEERING", 4, "A", 44, 29, null],
  ["14", "1", "24EN1101", "ENGLISH COMMUNICATION", 2, "A+", 51, 33, null],
  ["14", "1", "24ME1101", "ENGINEERING GRAPHICS", 2, "A+", 49, 34, null],
  ["14", "2", "24MT1202", "DIFFERENTIAL EQUATIONS", 4, "A", 45, 30, null],
  ["14", "2", "24CS1202", "PYTHON PROGRAMMING", 4, "O", 54, 19, 19],
  ["14", "2", "24EC1203", "DIGITAL LOGIC DESIGN", 4, "A+", 50, 17, 16],
  ["14", "2", "24CH1201", "ENGINEERING CHEMISTRY", 3, "A", 46, 33, null],
  ["14", "2", "24CS1205", "WEB TECHNOLOGIES", 3, "A+", 51, 17, 18],
  ["14", "2", "23UC0013", "UNIVERSAL HUMAN VALUES", 0, "P", null, null, null],
  ["15", "1", "24MT2103", "DISCRETE MATHEMATICS", 4, "A", 44, 32, null],
  ["15", "1", "24CS1204", "COMPUTER NETWORKS", 4, "A+", 50, 18, 18],
  ["15", "1", "24EC2101", "SIGNALS AND SYSTEMS", 4, "A+", 48, 17, 17],
  ["15", "1", "24CS1209", "CYBER SECURITY ESSENTIALS", 3, "A+", 49, 34, null],
  ["15", "1", "24DT2101", "DESIGN THINKING", 2, "O", 56, 37, null],
  ["15", "2", "24CS2101", "DATA STRUCTURES AND ALGORITHMS", 4, "O", 55, 19, 18],
  ["15", "2", "24CS2104", "OPERATING SYSTEMS", 4, "A+", 50, 17, 17],
  ["15", "2", "24CS2108", "DATABASE MANAGEMENT SYSTEMS", 4, "A+", 49, 18, 16],
  ["15", "2", "24MT2105", "PROBABILITY AND STATISTICS", 4, "A+", 50, 35, null],
  ["15", "2", "24CS2112", "SOFTWARE ENGINEERING", 3, "O", 54, 37, null],
  ["15", "2", "24EC2102", "COMPUTER ORGANIZATION", 3, "A", 45, 31, null],
];

const DEMO_GRADES = DEMO_RESULTS.map(([yearId, semId, code, name, credits, grade, internal, theory, lab]) => {
  const year = DEMO_OPTIONS.academic_years.find((y) => y.id === yearId)!.label;
  const sem = DEMO_OPTIONS.semesters.find((s) => s.id === semId)!.label;
  const external = theory === null ? null : theory + (lab ?? 0);
  return {
    yearId,
    semId,
    row: {
      course_code: code,
      course_name: name,
      term: `${year} ${sem}`,
      term_label: `${year} ${sem}`,
      academic_year: year,
      sem_type: semId === "1" ? "Odd" : "Even",
      term_sort_key: Number(year.slice(0, 4)) * 10 + Number(semId),
      credits,
      grade,
      grade_points: GRADE_POINTS[grade],
      internal_marks: internal,
      external_marks: external,
      total_marks: internal !== null && external !== null ? internal + external : null,
      external_theory_marks: theory,
      external_theory_status: theory === null ? null : "P",
      external_labs_marks: lab,
      external_labs_status: lab === null ? null : "P",
    } satisfies CgpaCourseRow,
  };
});

const gradeAverage = (rows: CgpaCourseRow[]) => {
  const credits = rows.reduce((sum, r) => sum + r.credits, 0);
  const points = rows.reduce((sum, r) => sum + r.credits * r.grade_points, 0);
  return { credits, points, gpa: credits > 0 ? Math.round((points / credits) * 100) / 100 : 0 };
};

const demoSeat = (offset: number, slot: string, code: string, name: string, type: string, room: string, seat: string) => ({
  exam_date: demoDate(offset),
  slot,
  course_code: code,
  course_name: name,
  exam_type: type,
  room_no: room,
  seat_no: seat,
});

const demoScript = (code: string, name: string, exam: string, bookletUrl: string, canRevalue = false): AnswerScriptItem => ({
  course_code: code,
  course_name: name,
  academic_year: "2026-2027",
  semester: "Odd Sem",
  study_year: "3",
  type: "sem-in",
  exam,
  eval_no: "1",
  booklet_url: bookletUrl,
  revaluation_available: canRevalue,
});

const DEMO_EXAMS: Omit<ExamsResponse, "end_results"> = {
  synced_at: NOW,
  failed_parts: [],
  seating: [
    demoSeat(5, "09:20-10:50", "24SC2006", "OBJECT ORIENTED PROGRAMMING", "SEM-EXAM2", "C408", "B14"),
    demoSeat(7, "09:20-10:50", "24EDS3101A", "ADVANCED EMBEDDED SYSTEMS", "SEM-EXAM2", "R301", "A09"),
    demoSeat(8, "13:50-15:20", "24CS03EF", "VISUAL PROGRAMMING", "SEM-EXAM2", "M204", "C21"),
    demoSeat(-40, "09:20-10:50", "24SC2006", "OBJECT ORIENTED PROGRAMMING", "SEM-EXAM1", "C402", "D03"),
    demoSeat(-38, "09:20-10:50", "24EC2229F", "WIRELESS SENSOR NETWORKS", "SEM-EXAM1", "C216", "A04"),
  ],
  answer_scripts: [
    demoScript("24EC2229F", "WIRELESS SENSOR NETWORKS", "SEM-EXAM1", "#demo-booklet-wsn"),
    demoScript("24SC2006", "OBJECT ORIENTED PROGRAMMING", "SEM-EXAM1", "#demo-booklet-oop"),
    demoScript("24EC3112", "DISCRETE TIME SIGNAL PROCESSING", "SEM-EXAM1", "#demo-booklet-dtsp", true),
    demoScript("24EDS3101A", "ADVANCED EMBEDDED SYSTEMS", "SEM-EXAM1", "#demo-booklet-aes"),
    demoScript("24CS03EF", "VISUAL PROGRAMMING", "SEM-EXAM1", ""),
  ],
  online_exams: [
    { "Course Code": "24CC3026", "Exam Title": "IoT Programming L1, Module 3 Quiz", Window: `${demoDate(6)} 10:00`, Status: "Scheduled" },
  ],
};

export function getDemoExams(yearId: string, semId: string): ExamsResponse {
  const rows = DEMO_GRADES.filter((g) => g.yearId === yearId && g.semId === semId).map((g) => g.row);
  const { credits, points, gpa } = gradeAverage(rows);
  return {
    ...DEMO_EXAMS,
    synced_at: new Date().toISOString(),
    end_results: rows.map(({ credits: rowCredits, grade_points, ...row }) => ({
      ...row,
      semester: row.term_label.split(" ").slice(1).join(" "),
      credits: String(rowCredits),
      grade_point: String(grade_points),
      promotion: "P",
    })),
    end_results_message: rows.length > 0 ? "" : "Result Schedule not Exists",
    end_results_summary:
      rows.length > 0
        ? { registered_credits: credits, obtained_credits: credits, cumulative_points: points, sgpa: gpa }
        : {},
  };
}

const demoQuestion = (no: string, max: number, marks: number | null, remarks = "", evaluator = "Evaluator 1") => ({
  question_no: no,
  max_marks: max,
  obtained_marks: marks,
  not_attempted: marks === null,
  remarks,
  evaluator_name: evaluator,
});

const DEMO_BOOKLET_QUESTIONS = [
  demoQuestion("1.A", 2, 2, "Precise definition"),
  demoQuestion("1.B", 2, 2),
  demoQuestion("1.C", 2, 1.5, "One property is missing"),
  demoQuestion("1.D", 2, 2, "", "Evaluator 2"),
  demoQuestion("1.E", 2, 2, "Good timing diagram", "Evaluator 2"),
  demoQuestion("1.F", 2, 0, "Wrong formula", "Evaluator 2"),
  demoQuestion("2.A", 4, 4, "Clear derivation"),
  demoQuestion("2.B", 4, 3, "Calculation slip in step 3"),
  demoQuestion("2.C", 4, 3, "", "Evaluator 2"),
  demoQuestion("3.A", 6, null),
  demoQuestion("3.B", 5, null),
  demoQuestion("4.A", 6, 5, "Units missing in the last line"),
  demoQuestion("4.B", 5, 5),
];

const answered = DEMO_BOOKLET_QUESTIONS.filter((q) => !q.not_attempted);
const maxOf = (list: { max_marks: number }[]) => list.reduce((sum, q) => sum + q.max_marks, 0);

export const DEMO_BOOKLET: BookletResponse = {
  title: "SEM-EXAM1 : 24EC2229F - WIRELESS SENSOR NETWORKS",
  student_name: "AARAV REDDY K",
  pdf_url: "",
  pdf_proxy_url: "",
  questions: DEMO_BOOKLET_QUESTIONS,
  summary: {
    total_obtained: answered.reduce((sum, q) => sum + (q.obtained_marks || 0), 0),
    attempted_max: maxOf(answered),
    paper_max: maxOf(DEMO_BOOKLET_QUESTIONS),
    attempted_count: answered.length,
    not_attempted_count: DEMO_BOOKLET_QUESTIONS.length - answered.length,
    remarks_count: DEMO_BOOKLET_QUESTIONS.filter((q) => q.remarks).length,
  },
};

export const DEMO_QP_OPTIONS: import("./types").QpOptionsResponse = {
  synced_at: NOW,
  sprofile_id: "demo",
  academic_years: DEMO_OPTIONS.academic_years,
  semesters: DEMO_OPTIONS.semesters,
  exam_types: [
    { id: "1", label: "Regular" },
    { id: "2", label: "Supply" },
    { id: "21", label: "Makeup Test" },
  ],
};

export const DEMO_QP_COURSES: Record<string, import("./types").QpCourseItem[]> = {
  "16-1": [
    { id: "82920", code: "24EC2229F", name: "WIRELESS SENSOR NETWORKS", label: "24EC2229F-WIRELESS SENSOR NETWORKS" },
    { id: "82921", code: "24EC3112", name: "DISCRETE TIME SIGNAL PROCESSING", label: "24EC3112-DISCRETE TIME SIGNAL PROCESSING" },
    { id: "82922", code: "24SC2006", name: "OBJECT ORIENTED PROGRAMMING", label: "24SC2006-OBJECT ORIENTED PROGRAMMING" },
    { id: "82925", code: "24EDS3101A", name: "ADVANCED EMBEDDED SYSTEMS", label: "24EDS3101A-ADVANCED EMBEDDED SYSTEMS" },
    { id: "82930", code: "24CS03EF", name: "VISUAL PROGRAMMING", label: "24CS03EF-VISUAL PROGRAMMING" },
  ],
  "15-2": [
    { id: "75765", code: "24EC2210", name: "NETWORK PROTOCOLS AND SECURITY", label: "24EC2210-NETWORK PROTOCOLS AND SECURITY" },
    { id: "75770", code: "24EC2209", name: "ELECTROMAGNETIC WAVES AND TRANSMISSION LINES", label: "24EC2209-ELECTROMAGNETIC WAVES AND TRANSMISSION LINES" },
    { id: "75780", code: "24CS01EF", name: "PYTHON FULL STACK DEVELOPMENT", label: "24CS01EF-PYTHON FULL STACK DEVELOPMENT" },
  ],
};

export const DEMO_QP_LIST: import("./types").QpListResponse = {
  synced_at: NOW,
  course_code: "24EC2210",
  course_name: "NETWORK PROTOCOLS AND SECURITY",
  components: [
    {
      exam: "Semester in Exam-I",
      type: "sem-in",
      mode: "Summative",
      set_no: 3,
      assigned: true,
      question_codes: ["1.A", "1.B", "1.C", "1.D", "1.E", "1.F", "2.A", "2.B", "2.C", "2.D", "3.A", "3.B", "4.A", "4.B", "5.A", "5.B", "6.A", "6.B"],
      raw_questions_label: "1.F-1.E-1.D-1.C-1.B-1.A-2.D-2.C-2.B-2.A-3.A-3.B-4.B-4.A-5.B-5.A-6.B-6.A",
      qp_url: "#demo-qp-paper-sem1",
    },
    {
      exam: "Semester in Exam-II",
      type: "sem-in",
      mode: "Summative",
      set_no: 2,
      assigned: true,
      question_codes: ["1.A", "1.B", "1.C", "1.D", "1.E", "1.F", "2.A", "2.B", "2.C", "2.D", "3.A", "3.B", "4.A", "4.B", "5.A", "5.B", "6.A", "6.B"],
      raw_questions_label: "1.A-1.B-1.C-1.D-1.E-1.F-2.A-2.B-2.C-2.D-3.A-3.B-4.A-4.B-5.A-5.B-6.A-6.B",
      qp_url: "#demo-qp-paper-sem2",
    },
    {
      exam: "End Semester Exam",
      type: "sem-end",
      mode: "Summative",
      set_no: 5,
      assigned: true,
      question_codes: ["1.A", "1.B", "1.C", "1.D", "1.E", "1.F", "1.G", "1.H", "2.A", "2.B", "2.C", "2.D", "3.A", "3.B", "4.A", "4.B", "5.A", "5.B", "6.A", "6.B", "7.A", "7.B", "8.A", "8.B", "9.A", "9.B", "10.A", "10.B"],
      raw_questions_label: "1.A-1.B-1.C-1.D-1.E-1.F-1.G-1.H-2.A-2.B-2.C-2.D-3.A-3.B-4.A-4.B-5.A-5.B-6.A-6.B-7.A-7.B-8.A-8.B-9.A-9.B-10.A-10.B",
      qp_url: "#demo-qp-paper-endsem",
    },
    {
      exam: "Lab In Semester Exam",
      type: "sem-in",
      mode: "Summative",
      set_no: null,
      assigned: false,
      question_codes: [],
      raw_questions_label: "No Set is Assigned",
      qp_url: null,
    },
    {
      exam: "ALM",
      type: "sem-in",
      mode: "Formative",
      set_no: null,
      assigned: false,
      question_codes: [],
      raw_questions_label: "No Set is Assigned",
      qp_url: null,
    },
    {
      exam: "Tutorial",
      type: "sem-in",
      mode: "Formative",
      set_no: null,
      assigned: false,
      question_codes: [],
      raw_questions_label: "No Set is Assigned",
      qp_url: null,
    },
    {
      exam: "Home Assignment and Textbook",
      type: "sem-in",
      mode: "Formative",
      set_no: null,
      assigned: false,
      question_codes: [],
      raw_questions_label: "No Set is Assigned",
      qp_url: null,
    },
  ],
};

export const DEMO_QP_PAPER: import("./types").QpPaperResponse = {
  title: "24EC2210 - NETWORK PROTOCOLS AND SECURITY (Semester in Exam-I)",
  degree: "B.Tech - Even Sem : Semester in Exam-I",
  academic_year: "2025-2026",
  course_code: "24EC2210",
  course_name: "NETWORK PROTOCOLS AND SECURITY",
  set_no: 3,
  time: "Time: 90 Minutes",
  max_marks: 50,
  instructions: "Answer All Questions. Scientific calculators are permitted.",
  total_questions: 18,
  questions: [
    {
      q_no: "1.A",
      marks: 2,
      co: "CO1",
      co_btl: "3",
      coi_btl: "2",
      plain_text: "Identify the types of networks based on geographical area or scale.",
      html_content: "<p>Identify the types of networks based on geographical area or scale.</p>",
    },
    {
      q_no: "1.B",
      marks: 2,
      co: "CO1",
      co_btl: "3",
      coi_btl: "2",
      plain_text: "Articulate the word Internet and distinguish between intranet and extranet.",
      html_content: "<p>Articulate the word Internet and distinguish between intranet and extranet.</p>",
    },
    {
      q_no: "1.C",
      marks: 2,
      co: "CO1",
      co_btl: "3",
      coi_btl: "2",
      plain_text: "Figure out different ways to address the framing problem in data link layer.",
      html_content: "<p>Figure out different ways to address the framing problem in data link layer.</p>",
    },
    {
      q_no: "1.D",
      marks: 2,
      co: "CO2",
      co_btl: "4",
      coi_btl: "2",
      plain_text: "Change the following IPv4 addresses from binary notation to dotted-decimal notation: 10010001 10001011 01001011 10101111.",
      html_content: "<p>Change the following IPv4 addresses from binary notation to dotted-decimal notation: <code>10010001 10001011 01001011 10101111</code>.</p>",
    },
    {
      q_no: "1.E",
      marks: 2,
      co: "CO2",
      co_btl: "4",
      coi_btl: "2",
      plain_text: "Identify the types of Random access protocols deployed in contention networks.",
      html_content: "<p>Identify the types of Random access protocols deployed in contention networks.</p>",
    },
    {
      q_no: "1.F",
      marks: 2,
      co: "CO2",
      co_btl: "4",
      coi_btl: "2",
      plain_text: "Find the class of each address: (a) 00000001 00001011 00001011 11101111, (b) 11000001 10000011 00011011 11111111, (c) 10100111 11011011 10001011 01101111.",
      html_content: "<p>Find the class of each address:</p><ul><li>a. 00000001 00001011 00001011 11101111</li><li>b. 11000001 10000011 00011011 11111111</li><li>c. 10100111 11011011 10001011 01101111</li></ul>",
    },
    {
      q_no: "2.A",
      marks: 4,
      co: "CO1",
      co_btl: "3",
      coi_btl: "2",
      plain_text: "Consider a 32-bit block of data 10100111 11001101 10111001 11101001 that has to be transmitted. If a 2D Parity check is used, what is the transmitted bit stream? Assume a frame size of 4-bit.",
      html_content: "<p>Consider a 32-bit block of data <code>10100111 11001101 10111001 11101001</code> that has to be transmitted. If a 2D Parity check is used, what is the transmitted bit stream? Assume a frame size of 4-bit.</p>",
    },
    {
      q_no: "2.B",
      marks: 4,
      co: "CO1",
      co_btl: "3",
      coi_btl: "2",
      plain_text: "The following character encoding is used in a data link protocol: A:01000111; B:11100011; FLAG:01111110; ESC:11100000. Show the bit sequence transmitted (in binary) for the four-character frame 'A FLAG B ESC' with byte stuffing.",
      html_content: "<p>The following character encoding is used in a data link protocol: A:01000111; B:11100011; FLAG:01111110; ESC:11100000. Show the bit sequence transmitted (in binary) for the four-character frame 'A FLAG B ESC' when byte stuffing is used.</p>",
    },
    {
      q_no: "3.A",
      marks: 5,
      co: "CO1",
      co_btl: "3",
      coi_btl: "2",
      plain_text: "Mention the drawback of the Go-back-N sliding window protocol and discuss how it can be prevented by the Selective Repeat protocol.",
      html_content: "<p>Mention the drawback of the Go-back-N sliding window protocol and discuss how it can be prevented by the Selective Repeat protocol with window size constraints.</p>",
    },
    {
      q_no: "3.B",
      marks: 6,
      co: "CO1",
      co_btl: "3",
      coi_btl: "3",
      plain_text: "A receiver received a 14-bit Hamming code as 10011001110101, assuming even parity. State whether the received data is correct or not. If not, locate the error bit and correct it.",
      html_content: "<p>A receiver received a 14-bit Hamming code as <code>10011001110101</code>, assuming even parity. State whether the received data is correct or not. If not, locate the error bit and write the corrected code word.</p>",
    },
    {
      q_no: "4.A",
      marks: 5,
      co: "CO1",
      co_btl: "3",
      coi_btl: "2",
      plain_text: "Identify the necessities and features of layered architecture and their interfaces in computer communication networks.",
      html_content: "<p>Identify the necessities and features of layered architecture and their interfaces in computer communication networks (OSI vs TCP/IP).</p>",
    },
    {
      q_no: "4.B",
      marks: 6,
      co: "CO1",
      co_btl: "3",
      coi_btl: "3",
      plain_text: "Suppose the following block of 32 bits is to be sent using an 8-bit checksum: 11100101 01101011 10001111 01011011. Calculate the checksum and verify the receiver check.",
      html_content: "<p>Suppose the following block of 32 bits is to be sent using an 8-bit checksum: <code>11100101 01101011 10001111 01011011</code>. Compute the checksum at sender and verify detection at receiver.</p>",
    },
  ],
};

export const DEMO_FEES: FeesResponse = {
  synced_at: NOW,
  dues: { "Tuition Fee": "0", "Hostel Fee": "0", "Exam Fee": "0" },
  payments: [
    { "Receipt No": "KL2026071842", Date: "14-07-2026", "Payment For": "Tuition Fee — 2026-2027 Odd Sem", Amount: "1,25,000", Mode: "UPI / NetBanking", Status: "SUCCESS" },
    { "Receipt No": "KL2026082910", Date: "22-08-2026", "Payment For": "ERP / SAP Fee", Amount: "1,500", Mode: "UPI", Status: "SUCCESS" },
    { "Receipt No": "KL2026101504", Date: "15-10-2026", "Payment For": "End Sem Exam Fee — Odd Sem", Amount: "2,200", Mode: "UPI", Status: "SUCCESS" },
    { "Receipt No": "KL2026011209", Date: "08-01-2026", "Payment For": "Tuition Fee — 2025-2026 Even Sem", Amount: "1,25,000", Mode: "NetBanking", Status: "SUCCESS" },
  ],
  sem_fee_structure: [
    {
      title: "Academic Tuition & Concession Summary (2026-2027)",
      headers: ["Component", "Total Fee (₹)", "Scholarship / Concession (₹)", "Paid (₹)", "Balance Due (₹)"],
      rows: [
        { Component: "Odd Sem Tuition Fee", "Total Fee (₹)": "1,40,000", "Scholarship / Concession (₹)": "15,000", "Paid (₹)": "1,25,000", "Balance Due (₹)": "0" },
        { Component: "Even Sem Tuition Fee", "Total Fee (₹)": "1,40,000", "Scholarship / Concession (₹)": "15,000", "Paid (₹)": "0", "Balance Due (₹)": "1,25,000" },
        { Component: "ERP / Portal Maintenance", "Total Fee (₹)": "1,500", "Scholarship / Concession (₹)": "0", "Paid (₹)": "1,500", "Balance Due (₹)": "0" },
      ],
    },
    {
      title: "Exam & Miscellaneous Dues",
      headers: ["Component", "Applicable Term", "Amount (₹)", "Status"],
      rows: [
        { Component: "End Sem Regular Exam Fee", "Applicable Term": "2026-2027 Odd Sem", "Amount (₹)": "2,200", Status: "Paid" },
        { Component: "Condonation Fee", "Applicable Term": "2026-2027 Odd Sem", "Amount (₹)": "0", Status: "Not Applicable" },
      ],
    },
  ],
};

export const DEMO_FEE_CATALOG: FeeCatalogResponse = {
  synced_at: NOW,
  categories: [
    "Career Development Fees",
    "Coursera Fee",
    "Detained Course Registration",
    "ERP/SAP Fee",
    "Employability Career Path",
    "End Sem Exam Fee",
    "Exam Section - Certificates",
    "Other Fees",
    "Placement",
    "Re Registration Fee",
    "Remedial Class Fee",
    "Skill Development Fees",
    "Sports",
    "Trainings Fee",
  ],
  catalog: [
    { category: "Exam Section - Certificates", item: "Migration Fee", price: 150, raw: "Migration Fee-150" },
    { category: "Exam Section - Certificates", item: "Revaluation Fee", price: 1000, raw: "Revaluation Fee-1000" },
    { category: "Exam Section - Certificates", item: "Personal Verification", price: 250, raw: "Personal Verification-250" },
    { category: "Exam Section - Certificates", item: "Photo Copy of Answer script", price: 0, raw: "Photo Copy of Answer script-0" },
    { category: "Exam Section - Certificates", item: "Duplicate Grade Card", price: 100, raw: "Duplicate Grade Card-100" },
    { category: "Exam Section - Certificates", item: "Duplicate CMM", price: 2000, raw: "Duplicate CMM-2000" },
    { category: "Exam Section - Certificates", item: "Duplicate Provisional Certificate", price: 2000, raw: "Duplicate Provisional Certificate-2000" },
    { category: "Exam Section - Certificates", item: "Duplicate OD", price: 3000, raw: "Duplicate OD-3000" },
    { category: "Exam Section - Certificates", item: "Malpractice Fine", price: 1000, raw: "Malpractice Fine-1000" },
    { category: "Exam Section - Certificates", item: "Condonation Fine", price: 500, raw: "Condonation Fine-500" },
    { category: "Exam Section - Certificates", item: "OD Certification fee OL (National)", price: 2000, raw: "OD Certification fee OL (National)-2000" },
    { category: "Exam Section - Certificates", item: "OD Certification fee OL (International)", price: 2500, raw: "OD Certification fee OL (International)-2500" },
    { category: "Coursera Fee", item: "Coursera Campus Annual License", price: 400, raw: "Coursera Campus Annual License-400" },
    { category: "End Sem Exam Fee", item: "Regular End Semester Exam Fee", price: 2200, raw: "Regular End Semester Exam Fee-2200" },
    { category: "End Sem Exam Fee", item: "Supplementary Exam Fee (Per Course)", price: 750, raw: "Supplementary Exam Fee (Per Course)-750" },
    { category: "ERP/SAP Fee", item: "ERP Annual Access & Services Fee", price: 1500, raw: "ERP Annual Access & Services Fee-1500" },
    { category: "Placement", item: "Campus Recruitment Training (CRT) Fee", price: 6500, raw: "Campus Recruitment Training (CRT) Fee-6500" },
    { category: "Remedial Class Fee", item: "Remedial Coaching Per Subject", price: 1500, raw: "Remedial Coaching Per Subject-1500" },
    { category: "Detained Course Registration", item: "Detained Course Re-Registration (Per Credit)", price: 2500, raw: "Detained Course Re-Registration (Per Credit)-2500" },
    { category: "Re Registration Fee", item: "Summer Term Course Registration", price: 4000, raw: "Summer Term Course Registration-4000" },
    { category: "Skill Development Fees", item: "Global Certification Bootcamp", price: 3500, raw: "Global Certification Bootcamp-3500" },
    { category: "Sports", item: "Gym & Indoor Stadium Membership (Sem)", price: 1200, raw: "Gym & Indoor Stadium Membership (Sem)-1200" },
    { category: "Other Fees", item: "Duplicate Student ID Card", price: 300, raw: "Duplicate Student ID Card-300" },
    { category: "Other Fees", item: "Bonafide / Study Conduct Certificate", price: 100, raw: "Bonafide / Study Conduct Certificate-100" },
    { category: "Career Development Fees", item: "Mock Technical Interview Series", price: 1000, raw: "Mock Technical Interview Series-1000" },
    { category: "Employability Career Path", item: "Industry Readiness Assessment", price: 800, raw: "Industry Readiness Assessment-800" },
    { category: "Trainings Fee", item: "Cloud & DevOps Hands-On Workshop", price: 1800, raw: "Cloud & DevOps Hands-On Workshop-1800" },
  ],
};

function buildDemoCgpa(): CgpaResponse {
  const courses: CgpaCourseRow[] = DEMO_GRADES.map((g) => g.row);
  const labels = [...new Set(courses.map((c) => c.term))];
  const soFar: CgpaCourseRow[] = [];
  const trend = labels.map((term) => {
    const rows = courses.filter((c) => c.term === term);
    soFar.push(...rows);
    const { credits, gpa } = gradeAverage(rows);
    return { term, credits, sgpa: gpa, cgpa: gradeAverage(soFar).gpa };
  });
  const { credits, gpa } = gradeAverage(courses);
  const awaited = DEMO_COURSES.courses;
  const awaitedCredits = awaited.reduce((sum, c) => sum + (c.credits || 0), 0);
  return {
    synced_at: NOW,
    overall_cgpa: gpa,
    total_credits: credits,
    obtained_credits: credits,
    awaiting_credits: awaitedCredits,
    awaiting_courses: awaited.map((c) => c.course_code),
    registered_credits: credits + awaitedCredits,
    trend,
    semester_summaries: labels.map((label) => {
      const rows = courses.filter((c) => c.term === label);
      const total = gradeAverage(rows);
      return {
        term_label: label,
        academic_year: rows[0].academic_year || "",
        sem_type: rows[0].sem_type || "Other",
        term_sort_key: rows[0].term_sort_key || 0,
        course_count: rows.length,
        credits: total.credits,
        sgpa: total.gpa,
      };
    }),
    courses,
  };
}

export const DEMO_CGPA: CgpaResponse = buildDemoCgpa();

export const DEMO_COUNSELLING: CounsellingResponse = {
  synced_at: NOW,
  counselor: {
    name: "Dr. A. Example",
    department: "Computer Science & Engineering",
    email: "counsellor@example.edu",
    cabin: "C-Block, Room 418",
  },
  entries: [
    { Date: demoDate(-6), Term: "2026-2027 Odd Sem", Category: "Attendance review", Remarks: "Good progress in Wireless Sensor Networks and Embedded Systems. Keep IoT Programming above 85% before the term ends.", Status: "Reviewed" },
    { Date: demoDate(-48), Term: "2026-2027 Odd Sem", Category: "Internship", Remarks: "Talked about the summer internship applications and the certificate exam in January.", Status: "Completed" },
    { Date: demoDate(-84), Term: "2026-2027 Odd Sem", Category: "Term plan", Remarks: "Registration checked for 7 subjects. Aim for an SGPA of 9.2.", Status: "Completed" },
  ],
};

const demoPaper = (offset: number, time: string, code: string, name: string) => ({
  Date: demoDate(offset),
  Time: time,
  "Course Code": code,
  "Course Name": name,
});

export const DEMO_HALLTICKET: HallticketResponse = {
  synced_at: NOW,
  published: true,
  message: "Your hall ticket is ready.",
  student_info: "AARAV REDDY K (2400030104), 2026-2027 Odd Sem",
  exams: [
    demoPaper(43, "09:30 to 12:30", "24SC2006", "OBJECT ORIENTED PROGRAMMING"),
    demoPaper(45, "09:30 to 12:30", "24EDS3101A", "ADVANCED EMBEDDED SYSTEMS"),
    demoPaper(48, "13:30 to 16:30", "24CS03EF", "VISUAL PROGRAMMING"),
    demoPaper(50, "09:30 to 12:30", "24EC2229F", "WIRELESS SENSOR NETWORKS"),
    demoPaper(53, "09:30 to 12:30", "24EC3112", "DISCRETE TIME SIGNAL PROCESSING"),
  ],
  has_file: false,
  terms: [],
};

export const DEMO_LIBRARY: LibraryResponse = {
  synced_at: NOW,
  summary: {
    issued_count: 2,
    overdue_count: 0,
    library_fine_inr: 0,
    total_fine_inr: 0,
    nodue_cleared: true,
  },
  issued_books: [
    {
      title: "Wireless Sensor Networks: Signal Processing and Communications",
      author: "Ananthram Swami, Qing Zhao",
      accession_no: "ECE-10482",
      issue_date: demoDate(-13),
      due_date: demoDate(2),
      status: "Due Soon",
      fine_inr: 0,
    },
    {
      title: "Embedded Systems Architecture",
      author: "Tammy Noergaard",
      accession_no: "CSE-28914",
      issue_date: demoDate(-4),
      due_date: demoDate(11),
      status: "Active",
      fine_inr: 0,
    },
  ],
  history: [
    {
      title: "Operating System Concepts",
      author: "Abraham Silberschatz",
      accession_no: "CSE-11873",
      issue_date: demoDate(-120),
      due_date: demoDate(-106),
      status: "Returned",
      fine_inr: 0,
    },
  ],
  nodue: [
    { department: "Central Library", status: "Cleared", remarks: "", dues_inr: 0 },
    { department: "Accounts", status: "Cleared", remarks: "", dues_inr: 0 },
    { department: "Hostel", status: "Cleared", remarks: "", dues_inr: 0 },
  ],
};

/** The first class that is over is marked present, the second one half absent, later ones are not posted. */
export function getDemoTodayStatus(
  weekly: Record<string, import("./types").TimetableSlot[]> | undefined,
  dateIso: string
): import("./types").TodayAttendanceStatusResponse {
  const { dayKey, minutesOfDay } = getIstDateParts();
  const statuses: Record<string, import("./types").TodayHourStatus[]> = {};

  (weekly?.[dayKey] || []).forEach((slot, idx) => {
    const key = `${slot.course_code.toUpperCase()}:${(slot.ltps || "L").toUpperCase()}`;
    const hours = slot.period_end - slot.period_start + 1;
    const posted = idx < 2 && getSlotTimeRange(slot).endMin <= minutesOfDay;
    statuses[key] = posted
      ? Array.from({ length: hours }, (_, i) => ({
          hour: slot.period_start + i,
          status: idx === 1 && i > 0 ? "A" : "P",
        }))
      : [];
  });

  return { date: dateIso, checked_at: new Date().toISOString(), statuses };
}
