import React, { useState } from "react";
import {
  Award,
  BookOpen,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  RefreshCw,
  Ticket,
  User,
  X,
} from "lucide-react";
import { formatRelativeTime } from "@/lib/cache";
import type { NavRoute, ProfileSummary, TermOptionsBundle } from "@/lib/types";

interface AppShellProps {
  route: NavRoute;
  onNavigate: (r: NavRoute) => void;
  demoMode: boolean;
  profile: ProfileSummary | null;
  studyYear: number;
  termOptions: TermOptionsBundle;
  yearId: string;
  semId: string;
  onTermChange: (yearId: string, semId: string) => void;
  lastSynced: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: NavRoute; label: string; icon: React.ElementType }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "attendance", label: "Attendance Register", icon: CheckSquare },
  { id: "courses", label: "Courses & Internals", icon: BookOpen },
  { id: "timetable", label: "Time Tables", icon: Clock },
  { id: "exams", label: "Exam Section", icon: FileText },
  { id: "fees", label: "Fee Payments & Catalog", icon: CreditCard },
  { id: "cgpa", label: "My CGPA", icon: Award },
  { id: "counselling", label: "Counselling Diary", icon: MessageSquare },
  { id: "hallticket", label: "Hallticket", icon: Ticket },
  { id: "profile", label: "Student Profile", icon: User },
];

export const AppShell: React.FC<AppShellProps> = ({
  route,
  onNavigate,
  demoMode,
  profile,
  studyYear,
  termOptions,
  yearId,
  semId,
  onTermChange,
  lastSynced,
  refreshing,
  onRefresh,
  onLogout,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#141413] border-r border-[#262523]">
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between px-4 border-b border-[#262523]">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D97736] text-[#0C0C0B] font-display font-bold text-sm">
            EK
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-tight text-[#F3F1EC] truncate">
                EasyKLERP
              </div>
              <div className="text-[11px] text-[#9B968E] truncate">KL University Workspace</div>
            </div>
          )}
        </div>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-[#9B968E] hover:bg-[#1C1B1A] hover:text-[#F3F1EC] transition-colors"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onNavigate(item.id);
                setMobileOpen(false);
              }}
              title={collapsed ? item.label : undefined}
              className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                active
                  ? "bg-[#D97736]/15 text-[#F3F1EC] border border-[#D97736]/35"
                  : "text-[#9B968E] border border-transparent hover:bg-[#1C1B1A] hover:text-[#F3F1EC]"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? "text-[#D97736]" : "text-[#9B968E] group-hover:text-[#F3F1EC]"
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Footer Student Pill */}
      <div className="border-t border-[#262523] p-3">
        {!collapsed && profile && (
          <div className="mb-2.5 rounded-lg bg-[#0C0C0B] border border-[#262523] px-3 py-2">
            <div className="text-xs font-semibold text-[#F3F1EC] truncate">{profile.name}</div>
            <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono text-[#9B968E]">
              <span>{profile.university_id}</span>
              <span className="text-[#D97736]">Year {studyYear}</span>
            </div>
          </div>
        )}
        <button
          onClick={onLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#262523] bg-[#1C1B1A] px-3 py-2 text-xs font-medium text-[#9B968E] hover:border-[#D1493F]/50 hover:text-[#EC756C] transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          {!collapsed && <span>{demoMode ? "Exit Demo Mode" : "Sign Out"}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#0C0C0B] text-[#F3F1EC]">
      {/* Desktop Persistent Sidebar */}
      <aside
        className={`no-print hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${
          collapsed ? "w-[72px]" : "w-[240px]"
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[260px] h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          >
            <button
              onClick={() => setMobileOpen(false)}
              className="m-4 rounded-lg bg-[#141413] p-2 text-[#F3F1EC] border border-[#262523]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky 64px Top Command Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#262523] bg-[#0C0C0B]/95 px-4 lg:px-6 backdrop-blur">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-[#262523] bg-[#141413] p-2 text-[#F3F1EC]"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2">
              <Calendar className="hidden sm:block h-4 w-4 text-[#D97736]" />
              <select
                value={yearId}
                onChange={(e) => onTermChange(e.target.value, semId)}
                aria-label="Academic Year"
                className="rounded-lg border border-[#262523] bg-[#141413] px-2.5 py-1.5 text-xs font-mono text-[#F3F1EC] focus:border-[#D97736] focus:outline-none"
              >
                {termOptions.academic_years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                  </option>
                ))}
              </select>

              <select
                value={semId}
                onChange={(e) => onTermChange(yearId, e.target.value)}
                aria-label="Semester"
                className="rounded-lg border border-[#262523] bg-[#141413] px-2.5 py-1.5 text-xs font-medium text-[#F3F1EC] focus:border-[#D97736] focus:outline-none"
              >
                {termOptions.semesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {demoMode && (
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-[#D97736]/40 bg-[#D97736]/15 px-2.5 py-1 text-[11px] font-mono font-medium text-[#E68748]">
                DEMO MODE
              </span>
            )}
            <div className="hidden md:flex items-center gap-2 rounded-lg border border-[#262523] bg-[#141413] px-3 py-1.5 text-xs text-[#9B968E]">
              <span
                className={`h-2 w-2 rounded-full ${
                  refreshing ? "bg-[#D99B26] animate-pulse" : "bg-[#2F9E66]"
                }`}
              />
              <span>{refreshing ? "Syncing..." : `Synced ${formatRelativeTime(lastSynced)}`}</span>
            </div>
            <button
              onClick={onRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 rounded-lg border border-[#262523] bg-[#141413] px-3 py-1.5 text-xs font-medium text-[#F3F1EC] hover:border-[#D97736]/60 hover:bg-[#1C1B1A] disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#D97736] ${refreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
};
