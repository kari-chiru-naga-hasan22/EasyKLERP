import { calculateSubjectModeMetrics } from "./attendanceMath";
import type {
  AttendanceComponent,
  AttendanceSubject,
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

const NOW = new Date().toISOString();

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
    { period_start: 1, period_end: 2, start_time: "07:10", end_time: "08:50", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006-L-S59", room: "C-408" },
    { period_start: 3, period_end: 4, start_time: "09:20", end_time: "11:00", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A-P-S52", room: "R-204 Lab" },
    { period_start: 5, period_end: 5, start_time: "11:10", end_time: "12:00", course_code: "24EC2229F", course_name: "Wireless Sensor Networks", label: "24EC2229F-L-S50", room: "C-312" },
    { period_start: 7, period_end: 8, start_time: "13:45", end_time: "15:25", course_code: "24CS03EF", course_name: "Visual Programming", label: "24CS03EF-P-S51", room: "M-105 Lab" },
  ],
  weekly: {
    MON: [
      { period_start: 1, period_end: 2, start_time: "07:10", end_time: "08:50", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006 (L)", room: "C-408" },
      { period_start: 3, period_end: 4, start_time: "09:20", end_time: "11:00", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A (P)", room: "R-204" },
      { period_start: 5, period_end: 5, start_time: "11:10", end_time: "12:00", course_code: "24EC2229F", course_name: "Wireless Sensor Networks", label: "24EC2229F (L)", room: "C-312" },
      { period_start: 7, period_end: 8, start_time: "13:45", end_time: "15:25", course_code: "24CS03EF", course_name: "Visual Programming", label: "24CS03EF (P)", room: "M-105" },
    ],
    TUE: [
      { period_start: 2, period_end: 3, start_time: "08:00", end_time: "10:10", course_code: "24EC3112", course_name: "Discrete Time Signal Processing", label: "24EC3112 (L)", room: "C-214" },
      { period_start: 4, period_end: 5, start_time: "10:10", end_time: "12:00", course_code: "24SDEC06", course_name: "Embedded Design", label: "24SDEC06 (S)", room: "R-302" },
      { period_start: 7, period_end: 8, start_time: "13:45", end_time: "15:25", course_code: "24CC3026", course_name: "IoT Programming - L1", label: "24CC3026 (S)", room: "L-108" },
    ],
    WED: [
      { period_start: 1, period_end: 2, start_time: "07:10", end_time: "08:50", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A (L)", room: "C-402" },
      { period_start: 3, period_end: 4, start_time: "09:20", end_time: "11:00", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006 (P)", room: "C-109 Lab" },
      { period_start: 6, period_end: 7, start_time: "12:00", end_time: "14:35", course_code: "24EC2229F", course_name: "Wireless Sensor Networks", label: "24EC2229F (P)", room: "R-110 Lab" },
    ],
    THU: [
      { period_start: 1, period_end: 2, start_time: "07:10", end_time: "08:50", course_code: "24CS03EF", course_name: "Visual Programming", label: "24CS03EF (L)", room: "C-410" },
      { period_start: 4, period_end: 5, start_time: "10:10", end_time: "12:00", course_code: "24EC3112", course_name: "Discrete Time Signal Processing", label: "24EC3112 (P)", room: "R-209 Lab" },
      { period_start: 7, period_end: 8, start_time: "13:45", end_time: "15:25", course_code: "24EDS3101A", course_name: "Advanced Embedded Systems", label: "24EDS3101A (T)", room: "C-304" },
    ],
    FRI: [
      { period_start: 2, period_end: 3, start_time: "08:00", end_time: "10:10", course_code: "24SC2006", course_name: "Object Oriented Programming", label: "24SC2006 (S)", room: "M-201" },
      { period_start: 5, period_end: 6, start_time: "11:10", end_time: "12:50", course_code: "24SDEC06", course_name: "Embedded Design", label: "24SDEC06 (L)", room: "C-316" },
    ],
    SAT: [
      { period_start: 2, period_end: 4, start_time: "08:00", end_time: "11:00", course_code: "24CC3026", course_name: "IoT Programming - L1", label: "24CC3026 (S)", room: "L-108" },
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

export const DEMO_COURSES: CoursesResponse = {
  synced_at: NOW,
  courses: [
    {
      course_code: "24SC2006",
      course_name: "OBJECT ORIENTED PROGRAMMING",
      faculty: "Dr. S. Ramesh Kumar",
      handout_url: "#demo-handout-oop",
      handout_summary: [
        "CO1: Java fundamentals, classes, constructors, encapsulation, static & final keywords",
        "CO2: Inheritance, polymorphism, abstract classes, interfaces, exception handling",
        "CO3: Collections Framework, Generics, Lambda expressions, Streams & File I/O",
        "CO4: Multithreading, Synchronization, JDBC & GUI / Design Patterns",
      ],
      total_weighted: 49.5,
      max_weighted: 60,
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
      handout_summary: [
        "CO1: ARM Cortex-M architecture, memory map, NVIC & exception handling",
        "CO2: Timers, PWM, ADC/DAC, DMA and peripheral bus interfaces (SPI, I2C, UART)",
        "CO3: FreeRTOS scheduling, tasks, semaphores, queues & deadlocks",
        "CO4: Low-power modes, watchdog timers & real-time hardware debugging",
      ],
      total_weighted: 52.2,
      max_weighted: 60,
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
      handout_summary: [
        "CO1: C# language essentials, CLR, OOP in .NET, delegates & events",
        "CO2: LINQ, Entity Framework Core, ADO.NET & async/await data processing",
        "CO3: Clean Architecture, Dependency Injection & design patterns in .NET",
        "CO4: ASP.NET Core Web API, Razor/MVC, authentication & deployment",
      ],
      total_weighted: 46.8,
      max_weighted: 60,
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
      handout_summary: [
        "CO1: WSN node hardware, sensing subsystems & energy models",
        "CO2: MAC protocols (S-MAC, B-MAC, IEEE 802.15.4) & duty cycling",
        "CO3: Routing protocols (LEACH, PEGASIS, AODV) & NS-2 simulation",
        "CO4: Localization, time synchronization & WSN security",
      ],
      total_weighted: 54.0,
      max_weighted: 60,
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
      handout_summary: [
        "CO1: Discrete-time signals, LTI systems, convolution & Z-transform",
        "CO2: DFT, FFT algorithms (DIT/DIF) & spectral analysis",
        "CO3: IIR filter design (Butterworth, Chebyshev) & bilinear transform",
        "CO4: FIR filter design using windows & multirate signal processing",
      ],
      total_weighted: 44.5,
      max_weighted: 60,
      components: [
        { name: "In-Sem Exam 1", max_marks: 50, weight: 20, total_marks: 36, weighted_marks: 14.4, co_breakdown: [] },
        { name: "In-Sem Exam 2", max_marks: 50, weight: 20, total_marks: 38, weighted_marks: 15.2, co_breakdown: [] },
        { name: "MATLAB Lab & HA", max_marks: 40, weight: 20, total_marks: 29.8, weighted_marks: 14.9, co_breakdown: [] },
      ],
    },
  ],
};

export const DEMO_EXAMS: ExamsResponse = {
  synced_at: NOW,
  seating: [
    { Date: "04-12-2026", Session: "FN (09:30 AM – 12:30 PM)", "Course Code": "24SC2006", "Course Name": "Object Oriented Programming", Block: "C-Block", Room: "C-408", Seat: "B-14" },
    { Date: "06-12-2026", Session: "FN (09:30 AM – 12:30 PM)", "Course Code": "24EDS3101A", "Course Name": "Advanced Embedded Systems", Block: "R-Block", Room: "R-301", Seat: "A-09" },
    { Date: "09-12-2026", Session: "AN (01:30 PM – 04:30 PM)", "Course Code": "24CS03EF", "Course Name": "Visual Programming", Block: "M-Block", Room: "M-204", Seat: "C-21" },
    { Date: "11-12-2026", Session: "FN (09:30 AM – 12:30 PM)", "Course Code": "24EC2229F", "Course Name": "Wireless Sensor Networks", Block: "C-Block", Room: "C-216", Seat: "A-04" },
  ],
  end_results: [
    { "Course Code": "24CS2101", "Course Name": "Data Structures & Algorithms", Term: "2025-2026 Even Sem", Credits: "4", Grade: "O", "Grade Points": "10", Status: "PASS" },
    { "Course Code": "24CS2104", "Course Name": "Operating Systems", Term: "2025-2026 Even Sem", Credits: "4", Grade: "A+", "Grade Points": "9", Status: "PASS" },
    { "Course Code": "24CS2108", "Course Name": "Database Management Systems", Term: "2025-2026 Even Sem", Credits: "4", Grade: "A+", "Grade Points": "9", Status: "PASS" },
    { "Course Code": "24EC2102", "Course Name": "Computer Organization", Term: "2025-2026 Even Sem", Credits: "3", Grade: "A", "Grade Points": "8", Status: "PASS" },
  ],
  answer_scripts: [
    { Exam: "In-Sem 2", "Course Code": "24SC2006", "Course Name": "Object Oriented Programming", Marks: "41 / 50", Status: "Evaluated — Script Available" },
    { Exam: "In-Sem 2", "Course Code": "24EDS3101A", "Course Name": "Advanced Embedded Systems", Marks: "44 / 50", Status: "Evaluated — Script Available" },
    { Exam: "In-Sem 2", "Course Code": "24CS03EF", "Course Name": "Visual Programming", Marks: "38 / 50", Status: "Evaluated — Script Available" },
  ],
  online_exams: [
    { "Course Code": "24CC3026", "Exam Title": "IoT Programming L1 — Module 3 Quiz", Window: "30-11-2026 10:00 AM", Status: "Scheduled" },
  ],
};

export const DEMO_FEES: FeesResponse = {
  synced_at: NOW,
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

export const DEMO_CGPA: CgpaResponse = {
  synced_at: NOW,
  overall_cgpa: 8.86,
  total_credits: 86,
  trend: [
    { term: "2024-2025 Odd", credits: 21, sgpa: 8.52, cgpa: 8.52 },
    { term: "2024-2025 Even", credits: 22, sgpa: 8.81, cgpa: 8.67 },
    { term: "2025-2026 Odd", credits: 21, sgpa: 8.95, cgpa: 8.76 },
    { term: "2025-2026 Even", credits: 22, sgpa: 9.14, cgpa: 8.86 },
  ],
  courses: [
    { course_code: "24CS2101", course_name: "Data Structures & Algorithms", term: "2025-2026 Even", credits: 4, grade: "O", grade_points: 10 },
    { course_code: "24CS2104", course_name: "Operating Systems", term: "2025-2026 Even", credits: 4, grade: "A+", grade_points: 9 },
    { course_code: "24CS2108", course_name: "Database Management Systems", term: "2025-2026 Even", credits: 4, grade: "A+", grade_points: 9 },
    { course_code: "24CS2112", course_name: "Software Engineering", term: "2025-2026 Even", credits: 3, grade: "O", grade_points: 10 },
    { course_code: "24EC2102", course_name: "Computer Organization", term: "2025-2026 Even", credits: 3, grade: "A", grade_points: 8 },
    { course_code: "24MT2105", course_name: "Probability & Statistics", term: "2025-2026 Even", credits: 4, grade: "A+", grade_points: 9 },
    { course_code: "24CS1201", course_name: "Problem Solving with Python", term: "2025-2026 Odd", credits: 4, grade: "O", grade_points: 10 },
    { course_code: "24CS1204", course_name: "Computer Networks", term: "2025-2026 Odd", credits: 4, grade: "A+", grade_points: 9 },
    { course_code: "24CS1209", course_name: "Cyber Security Essentials", term: "2025-2026 Odd", credits: 3, grade: "A+", grade_points: 9 },
  ],
};

export const DEMO_COUNSELLING: CounsellingResponse = {
  synced_at: NOW,
  counselor: {
    name: "Dr. M V Sangameswar",
    department: "Computer Science & Engineering",
    email: "mvsangameswar@kluniversity.in",
    cabin: "C-Block, Room 418",
  },
  entries: [
    { Date: "18-11-2026", Term: "2026-2027 Odd Sem", Category: "Attendance & Internals Review", Remarks: "Strong progress in WSN and Advanced Embedded Systems. Maintain attendance above 85% in IoT Programming L1 (24CC3026) before semester close.", Status: "Reviewed" },
    { Date: "03-10-2026", Term: "2026-2027 Odd Sem", Category: "Project & Internship Prep", Remarks: "Discussed NPTEL IoT exam preparation and RAG / Agentic AI portfolio projects for upcoming summer internship interviews.", Status: "Completed" },
    { Date: "14-08-2026", Term: "2026-2027 Odd Sem", Category: "Semester Goal Setting", Remarks: "Course registration verified for 7 subjects. Target SGPA set to 9.2+.", Status: "Completed" },
  ],
};

export const DEMO_HALLTICKET: HallticketResponse = {
  synced_at: NOW,
  published: true,
  message: "Hallticket ready for print/download.",
  student_info: "AARAV REDDY K (2400030104) — B.Tech R24 — 2026-2027 Odd Sem (Regular)",
  options: DEMO_OPTIONS,
  exams: [
    { "Course Code": "24SC2006", "Course Name": "Object Oriented Programming", Date: "04-12-2026", Time: "09:30 AM – 12:30 PM", Eligibility: "Eligible (87%)" },
    { "Course Code": "24EDS3101A", "Course Name": "Advanced Embedded Systems", Date: "06-12-2026", Time: "09:30 AM – 12:30 PM", Eligibility: "Eligible (91%)" },
    { "Course Code": "24CS03EF", "Course Name": "Visual Programming", Date: "09-12-2026", Time: "01:30 PM – 04:30 PM", Eligibility: "Eligible (85%)" },
    { "Course Code": "24EC2229F", "Course Name": "Wireless Sensor Networks", Date: "11-12-2026", Time: "09:30 AM – 12:30 PM", Eligibility: "Eligible (100%)" },
    { "Course Code": "24EC3112", "Course Name": "Discrete Time Signal Processing", Date: "13-12-2026", Time: "09:30 AM – 12:30 PM", Eligibility: "Eligible (87%)" },
  ],
};
