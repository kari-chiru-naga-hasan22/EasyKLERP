import React, { useState, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Download,
  ExternalLink,
  Sliders,
  CheckCircle2,
  HelpCircle,
  FileText,
  AlertCircle,
  Search,
  Printer,
  Sparkles,
} from "lucide-react";
import { api } from "../lib/api";
import type { BookletQuestion, BookletResponse } from "../lib/types";

interface BookletViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookletUrl: string;
  courseCode: string;
  courseName: string;
  examName?: string;
  revaluationAvailable?: boolean;
  revaluationUrl?: string;
  isDemo?: boolean;
}

export const BookletViewerModal: React.FC<BookletViewerModalProps> = ({
  isOpen,
  onClose,
  bookletUrl,
  courseCode,
  courseName,
  examName = "In Sem Exam",
  revaluationAvailable,
  revaluationUrl,
  isDemo = false,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [bookletData, setBookletData] = useState<BookletResponse | null>(null);

  // Viewer state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [invertScan, setInvertScan] = useState<boolean>(false);
  const [activeFilter, setActiveFilter] = useState<"all" | "remarks" | "unattempted">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [viewMode, setViewMode] = useState<"image" | "pdf">("image");
  const [imageError, setImageError] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showScorecard, setShowScorecard] = useState<boolean>(true);

  // Pan / Drag state
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const toggleFullscreen = () => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        if (document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().catch(() => {});
        }
      } else {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
      return next;
    });
  };

  // Sync with browser native fullscreen exit (e.g. Esc pressed natively)
  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  // Load booklet data on open or URL change
  useEffect(() => {
    if (!isOpen || !bookletUrl) return;

    let isMounted = true;
    setLoading(true);
    setError(null);
    setCurrentPage(1);
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
    setImageError(false);
    setViewMode("image");

    api
      .booklet(bookletUrl, isDemo)
      .then((data) => {
        if (!isMounted) return;
        setBookletData(data);
        if (!isDemo && data.pdf_proxy_url) {
          setViewMode("pdf");
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        setError(err.message || "Failed to load answer script booklet.");
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, bookletUrl, isDemo]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing inside input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      const total = bookletData?.total_pages || 1;

      switch (e.key) {
        case "Escape":
          if (isFullscreen) {
            setIsFullscreen(false);
            if (document.fullscreenElement && document.exitFullscreen) {
              document.exitFullscreen().catch(() => {});
            }
          } else {
            onClose();
          }
          break;
        case "f":
        case "F":
          e.preventDefault();
          toggleFullscreen();
          break;
        case "m":
        case "M":
        case "s":
        case "S":
          e.preventDefault();
          setShowScorecard((prev) => !prev);
          break;
        case "ArrowLeft":
          e.preventDefault();
          setCurrentPage((prev) => Math.max(1, prev - 1));
          break;
        case "ArrowRight":
          e.preventDefault();
          setCurrentPage((prev) => Math.min(total, prev + 1));
          break;
        case "+":
        case "=":
          e.preventDefault();
          setZoom((prev) => Math.min(3, +(prev + 0.25).toFixed(2)));
          break;
        case "-":
        case "_":
          e.preventDefault();
          setZoom((prev) => Math.max(0.5, +(prev - 0.25).toFixed(2)));
          break;
        case "0":
          e.preventDefault();
          setZoom(1);
          setPan({ x: 0, y: 0 });
          break;
        case "r":
        case "R":
          e.preventDefault();
          setRotation((prev) => (prev + 90) % 360);
          break;
        case "i":
        case "I":
          e.preventDefault();
          setInvertScan((prev) => !prev);
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, bookletData, onClose, isFullscreen]);

  // Pan interaction handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom <= 1) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || zoom <= 1) return;
    setPan({
      x: e.clientX - dragStartRef.current.x,
      y: e.clientY - dragStartRef.current.y,
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  // Filtered questions
  const filteredQuestions = useMemo(() => {
    if (!bookletData?.questions) return [];
    return bookletData.questions.filter((q) => {
      if (activeFilter === "remarks" && (!q.remarks || !q.remarks.trim())) {
        return false;
      }
      if (activeFilter === "unattempted" && !q.not_attempted) {
        return false;
      }
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesQ = q.question_no.toLowerCase().includes(query);
        const matchesRem = q.remarks?.toLowerCase().includes(query);
        const matchesEval = q.evaluator_name?.toLowerCase().includes(query);
        if (!matchesQ && !matchesRem && !matchesEval) return false;
      }
      return true;
    });
  }, [bookletData, activeFilter, searchQuery]);

  if (!isOpen) return null;

  const totalPages = bookletData?.total_pages || (isDemo ? 5 : 1);
  const currentPageObj = bookletData?.pages?.find((p) => p.page_number === currentPage);
  const imageSrc = currentPageObj?.image_proxy_url || "";

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md transition-all ${
        isFullscreen ? "p-0" : "p-2 sm:p-4 lg:p-6"
      }`}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.98 }}
        transition={{ duration: 0.15, ease: "easeOut" }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full flex flex-col bg-surface-1 shadow-2xl overflow-hidden transition-all duration-200 ${
          isFullscreen
            ? "h-screen w-screen max-w-none max-h-none rounded-none border-0"
            : "max-w-7xl h-[94vh] rounded-xl border border-hairline-strong"
        }`}
      >
        {/* Top Command Bar */}
        <div className="flex items-center justify-between border-b border-hairline px-4 py-3 bg-surface-2/80 shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-emerald shrink-0">
              <FileText className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className="font-mono font-semibold text-brass">{courseCode}</span>
                <span className="text-ink-muted">•</span>
                <span className="rounded bg-surface-1 px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary border border-hairline">
                  {examName}
                </span>
                {bookletData?.student_name && (
                  <>
                    <span className="text-ink-muted hidden sm:inline">•</span>
                    <span className="text-ink-muted text-[11px] hidden sm:inline">
                      Candidate: <strong className="text-ink-primary font-medium">{bookletData.student_name}</strong>
                    </span>
                  </>
                )}
              </div>
              <h2 className="text-sm sm:text-base font-semibold text-ink-primary truncate">
                {bookletData?.title || courseName}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {revaluationAvailable && (
              <a
                href={
                  revaluationUrl && !revaluationUrl.startsWith("#")
                    ? revaluationUrl.startsWith("http")
                      ? revaluationUrl
                      : `https://newerp.kluniversity.in/${revaluationUrl.replace(/^\//, "")}`
                    : "https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentendexamresult%2Fview_my_answer_scripts"
                }
                target="_blank"
                rel="noopener noreferrer"
                title="Apply Revaluation on official KLERP portal (Strictly external/read-only)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-brass/40 bg-brass/10 px-2.5 py-1 text-xs font-medium text-brass hover:bg-brass/20 transition-colors"
              >
                <span>Revaluation Available</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}

            {bookletData?.summary && (
              <button
                onClick={() => setShowScorecard((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono font-medium transition-colors ${
                  showScorecard
                    ? "bg-surface-1 text-ink-secondary border-hairline hover:text-ink-primary hover:border-hairline-strong"
                    : "bg-brass/15 text-brass border-brass/40 hover:bg-brass/25 shadow-sm"
                }`}
                title={showScorecard ? "Hide scorecard & expand booklet page to 100% width (M)" : "Show scorecard & questions marks table (M)"}
              >
                {showScorecard ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">
                  {showScorecard ? "Hide Marks" : `Score (${bookletData.summary.total_obtained}/${bookletData.summary.attempted_max})`}
                </span>
              </button>
            )}

            {bookletData?.pdf_proxy_url && (
              <button
                onClick={() => setViewMode((m) => (m === "pdf" ? "image" : "pdf"))}
                className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1 text-xs text-ink-secondary hover:text-ink-primary hover:border-emerald/50 transition-colors"
                title="Toggle between Canvas view and Native PDF Reader"
              >
                <FileText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{viewMode === "pdf" ? "Canvas" : "Native PDF"}</span>
              </button>
            )}

            {bookletData?.pdf_proxy_url && (
              <a
                href={bookletData.pdf_proxy_url}
                target="_blank"
                rel="noopener noreferrer"
                download="evaluated_booklet.pdf"
                className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1 text-xs text-ink-secondary hover:text-ink-primary hover:border-emerald/50 transition-colors"
                title="Open raw PDF file"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">PDF</span>
              </a>
            )}

            <button
              onClick={toggleFullscreen}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                isFullscreen
                  ? "bg-emerald/20 text-emerald border-emerald/50 hover:bg-emerald/30"
                  : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary hover:border-hairline-strong"
              }`}
              title={isFullscreen ? "Exit Fullscreen (F / Esc)" : "Fullscreen Mode (F)"}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors"
              title="Close (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Modal Main Workspace: Split-Pane Grid */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 divide-y lg:divide-y-0 lg:divide-x divide-hairline">
          {/* Left Pane (Booklet Viewer Canvas) */}
          <div
            className={`flex flex-col h-full min-h-0 bg-canvas/60 relative transition-all duration-200 ${
              showScorecard ? "lg:col-span-8" : "lg:col-span-12"
            }`}
          >
            {/* Viewer Toolbar */}
            <div className="flex items-center justify-between border-b border-hairline px-3 py-2 bg-surface-1 text-xs gap-2 shrink-0 flex-wrap">
              {/* Pagination controls */}
              <div className="flex items-center gap-1">
                <button
                  disabled={currentPage <= 1 || loading}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1 rounded border border-hairline bg-surface-2 text-ink-secondary hover:text-ink-primary disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  title="Previous Page (←)"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="flex items-center gap-1 px-2 font-mono text-[11px] text-ink-primary">
                  <span>Page</span>
                  <span className="font-semibold text-emerald">{currentPage}</span>
                  <span className="text-ink-muted">/</span>
                  <span className="text-ink-muted">{totalPages}</span>
                </div>
                <button
                  disabled={currentPage >= totalPages || loading}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1 rounded border border-hairline bg-surface-2 text-ink-secondary hover:text-ink-primary disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  title="Next Page (→)"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {/* View manipulation controls */}
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                  className="p-1.5 rounded border border-hairline bg-surface-2 text-ink-secondary hover:text-ink-primary transition-colors"
                  title="Zoom Out (-)"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="px-2 py-1 rounded border border-hairline bg-surface-2 font-mono text-[11px] text-ink-secondary hover:text-ink-primary transition-colors"
                  title="Reset Zoom (0)"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                  className="p-1.5 rounded border border-hairline bg-surface-2 text-ink-secondary hover:text-ink-primary transition-colors"
                  title="Zoom In (+)"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <div className="h-4 w-px bg-hairline mx-1" />
                <button
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className={`p-1.5 rounded border border-hairline bg-surface-2 transition-colors ${
                    rotation !== 0 ? "text-brass border-brass/40" : "text-ink-secondary hover:text-ink-primary"
                  }`}
                  title="Rotate 90° (R)"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setInvertScan((v) => !v)}
                  className={`px-2 py-1 rounded border font-mono text-[11px] transition-colors ${
                    invertScan
                      ? "bg-emerald/20 text-emerald border-emerald/50"
                      : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                  }`}
                  title="Toggle Invert / High-contrast scan filter for faint pencil (I)"
                >
                  Invert
                </button>

                {!showScorecard && bookletData?.summary && (
                  <button
                    onClick={() => setShowScorecard(true)}
                    className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-brass/30 bg-brass/10 px-2 py-1 text-[11px] font-mono text-brass hover:bg-brass/20 transition-colors ml-1"
                    title="Click to view question-wise marks breakdown (M)"
                  >
                    <Sliders className="h-3 w-3" />
                    <span>Marks: {bookletData.summary.total_obtained}/{bookletData.summary.attempted_max}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Canvas / Viewport */}
            <div
              className={`flex-1 relative overflow-hidden flex items-center justify-center p-2 sm:p-4 select-none ${
                isDragging ? "cursor-grabbing" : zoom > 1 ? "cursor-grab" : "cursor-default"
              }`}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
            >
              {loading && (
                <div className="flex flex-col items-center gap-3 text-ink-secondary text-sm">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald border-t-transparent" />
                  <span>Loading evaluated booklet script...</span>
                </div>
              )}

              {error && (
                <div className="max-w-md rounded-xl border border-condonation-border bg-condonation-bg/40 p-5 text-center">
                  <AlertCircle className="mx-auto h-8 w-8 text-condonation" />
                  <h4 className="mt-2 text-sm font-semibold text-condonation">Script Booklet Unavailable</h4>
                  <p className="mt-1 text-xs text-ink-muted">{error}</p>
                  {revaluationAvailable && (
                    <div className="mt-4 pt-3 border-t border-hairline text-xs text-ink-secondary">
                      The official booklet may still be pending digitization by the Exam Cell.
                    </div>
                  )}
                </div>
              )}

              {!loading && !error && (
                !isDemo && (viewMode === "pdf" || imageError) && bookletData?.pdf_proxy_url ? (
                  <div className="w-full h-full flex flex-col p-1 sm:p-2 select-text min-h-0 flex-1">
                    <iframe
                      src={`${bookletData.pdf_proxy_url}#page=${currentPage}&toolbar=1&navpanes=1`}
                      title={`Evaluated Answer Booklet - Page ${currentPage}`}
                      className="w-full flex-1 h-full min-h-[72vh] rounded-lg border border-hairline bg-white shadow-xl min-h-0"
                    />
                  </div>
                ) : (
                  <div
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                      transformOrigin: "center center",
                      transition: isDragging ? "none" : "transform 0.12s ease-out",
                      filter: invertScan ? "invert(1) hue-rotate(180deg) contrast(1.15)" : "none",
                    }}
                    className="max-h-full max-w-full flex items-center justify-center"
                  >
                    {imageSrc && !isDemo && !imageError ? (
                      <img
                        src={imageSrc}
                        alt={`Answer Booklet Page ${currentPage}`}
                        className="max-h-[78vh] w-auto object-contain rounded shadow-lg border border-hairline bg-white"
                        loading="eager"
                        onError={() => {
                          setImageError(true);
                        }}
                      />
                    ) : (
                    /* High-Fidelity Architectural Simulated Evaluated Sheet for Demo / Offline */
                    <div className="w-[540px] h-[740px] rounded-lg border border-hairline bg-[#FAF8F5] dark:bg-[#151916] text-[#222] dark:text-[#EAE6DE] p-6 shadow-2xl relative flex flex-col justify-between font-mono select-none overflow-hidden">
                      {/* Watermark */}
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-5 dark:opacity-[0.03]">
                        <span className="text-7xl font-bold tracking-widest -rotate-45 font-display text-emerald">
                          KLU EVALUATED
                        </span>
                      </div>

                      {/* Sheet Header */}
                      <div className="border-b-2 border-current pb-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-[10px] tracking-wider text-ink-muted uppercase">
                              K L Deemed to be University
                            </div>
                            <div className="text-xs font-bold tracking-wide">
                              OFFICIAL EVALUATED ANSWER BOOKLET
                            </div>
                          </div>
                          <div className="text-right text-[10px]">
                            <span className="border border-current px-1.5 py-0.5 rounded">
                              PAGE {currentPage} OF {totalPages}
                            </span>
                          </div>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] bg-black/5 dark:bg-white/5 p-2 rounded">
                          <div>
                            <span className="text-ink-muted">Course:</span>{" "}
                            <strong>{courseCode}</strong>
                          </div>
                          <div>
                            <span className="text-ink-muted">Exam:</span>{" "}
                            <strong>{examName}</strong>
                          </div>
                          <div>
                            <span className="text-ink-muted">Candidate:</span>{" "}
                            <strong>{bookletData?.student_name || "KARI CHIRU NAGA HASAN"}</strong>
                          </div>
                          <div>
                            <span className="text-ink-muted">Evaluation:</span>{" "}
                            <strong className="text-emerald">VERIFIED BY EXAM CELL</strong>
                          </div>
                        </div>
                      </div>

                      {/* Ruled Notebook Simulation */}
                      <div className="flex-1 my-4 space-y-4 text-xs font-sans text-ink-secondary/90 leading-relaxed relative">
                        {currentPage === 1 && (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between border-b border-emerald/30 pb-1">
                              <span className="font-mono text-emerald font-semibold">Q1.A Solution</span>
                              <span className="font-mono text-[10px] text-emerald bg-emerald/10 px-1 rounded">
                                [2 / 2 Marks] ✓
                              </span>
                            </div>
                            <p className="text-xs italic pl-2 border-l-2 border-emerald/40 font-serif text-ink-primary">
                              "Sensor nodes consist of 4 core subsystems: Sensing unit (sensor + ADC), Processing unit (microcontroller + memory), Transceiver unit (RF module), and Power unit (battery). In energy-constrained environments, duty cycling is deployed."
                            </p>

                            <div className="flex items-center justify-between border-b border-emerald/30 pb-1 pt-2">
                              <span className="font-mono text-emerald font-semibold">Q1.B Solution</span>
                              <span className="font-mono text-[10px] text-emerald bg-emerald/10 px-1 rounded">
                                [2 / 2 Marks] ✓
                              </span>
                            </div>
                            <p className="text-xs italic pl-2 border-l-2 border-emerald/40 font-serif text-ink-primary">
                              "LEACH (Low-Energy Adaptive Clustering Hierarchy) utilizes randomized rotation of local cluster heads to evenly distribute the energy load among sensor nodes in the network."
                            </p>
                          </div>
                        )}

                        {currentPage === 2 && (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between border-b border-emerald/30 pb-1">
                              <span className="font-mono text-emerald font-semibold">Q2.A Derivation</span>
                              <span className="font-mono text-[10px] text-emerald bg-emerald/10 px-1 rounded">
                                [4 / 4 Marks] ✓
                              </span>
                            </div>
                            <div className="p-3 bg-surface-2 rounded font-mono text-[11px] text-ink-primary space-y-1">
                              <div>T(n) = P / (1 - P * (r mod 1/P)) if n ∈ G</div>
                              <div className="text-ink-muted">where P = desired cluster percentage, r = current round</div>
                              <div className="text-emerald font-semibold">Evaluator Remark: "Flawless probabilistic proof"</div>
                            </div>
                          </div>
                        )}

                        {currentPage > 2 && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between border-b border-hairline pb-1">
                              <span className="font-mono font-semibold text-ink-primary">
                                Section Solution — Page {currentPage}
                              </span>
                              <span className="font-mono text-[10px] text-brass bg-brass/10 px-1 rounded">
                                Evaluated
                              </span>
                            </div>
                            <p className="text-xs italic pl-2 border-l-2 border-brass/40 font-serif text-ink-primary">
                              Detailed architectural diagrams, mathematical formulations, and energy consumption state transitions as evaluated by the faculty panel.
                            </p>
                            <div className="h-32 rounded border border-dashed border-hairline flex items-center justify-center text-xs text-ink-muted">
                              [Handwritten Equation & Architecture Schematic Grid]
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Sheet Footer Rubric */}
                      <div className="border-t border-hairline pt-3 flex items-center justify-between text-[10px] text-ink-muted">
                        <div>KL Deemed to be University • Examination Branch</div>
                        <div className="font-mono text-emerald font-bold">SCRIPTPATH VALIDATED</div>
                      </div>
                    </div>
                  )}
                </div>
                )
              )}
            </div>

            {/* Bottom Page Thumbnail Scrubber */}
            <div className="border-t border-hairline bg-surface-1 px-3 py-2 flex items-center gap-2 overflow-x-auto shrink-0">
              <span className="text-[10px] font-mono text-ink-muted uppercase shrink-0">Jump To:</span>
              <div className="flex items-center gap-1.5 min-w-0">
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`h-7 px-2.5 rounded font-mono text-xs font-medium border transition-colors ${
                      currentPage === pageNum
                        ? "bg-emerald text-canvas border-emerald"
                        : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary hover:border-hairline-strong"
                    }`}
                  >
                    P{pageNum}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Pane (Evaluation Scorecard & Remarks) */}
          {showScorecard && (
            <div className="lg:col-span-4 flex flex-col h-full min-h-0 bg-surface-1 animate-in fade-in duration-150">
              {/* Scorecard Header KPI Summary */}
              <div className="border-b border-hairline p-4 bg-surface-2/60 shrink-0">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-mono text-ink-muted uppercase tracking-wider">Evaluation Score</span>
                  <span className="text-xs font-mono text-emerald">
                    {bookletData?.summary
                      ? `${Math.round(
                          (bookletData.summary.total_obtained / Math.max(1, bookletData.summary.attempted_max)) * 100
                        )}% attempted score`
                      : ""}
                  </span>
                </div>

                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-3xl font-bold text-ink-primary">
                    {bookletData?.summary?.total_obtained ?? "—"}
                  </span>
                  <span className="font-mono text-base text-ink-muted">
                    / {bookletData?.summary?.attempted_max ?? "—"}
                  </span>
                  <span className="text-xs font-mono text-ink-muted ml-auto">
                    Paper Max: <strong>{bookletData?.summary?.paper_max ?? "—"}</strong>
                  </span>
                </div>

                {/* KPI Mini Pills */}
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs font-mono">
                  <div className="rounded-lg border border-hairline bg-surface-1 p-1.5">
                    <div className="text-[10px] text-ink-muted">Attempted</div>
                    <div className="font-bold text-emerald">
                      {bookletData?.summary?.attempted_count ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-hairline bg-surface-1 p-1.5">
                    <div className="text-[10px] text-ink-muted">Not Attempted</div>
                    <div className="font-bold text-ink-muted">
                      {bookletData?.summary?.not_attempted_count ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-hairline bg-surface-1 p-1.5">
                    <div className="text-[10px] text-ink-muted">Remarks</div>
                    <div className="font-bold text-brass">
                      {bookletData?.summary?.remarks_count ?? "—"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Filter Chips & Search Bar */}
              <div className="p-3 border-b border-hairline space-y-2 shrink-0 bg-surface-1">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setActiveFilter("all")}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                      activeFilter === "all"
                        ? "bg-emerald/15 text-emerald border-emerald/40"
                        : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                    }`}
                  >
                    All ({bookletData?.questions?.length || 0})
                  </button>
                  <button
                    onClick={() => setActiveFilter("remarks")}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                      activeFilter === "remarks"
                        ? "bg-brass/15 text-brass border-brass/40"
                        : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                    }`}
                  >
                    Remarks ({bookletData?.summary?.remarks_count || 0})
                  </button>
                  <button
                    onClick={() => setActiveFilter("unattempted")}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                      activeFilter === "unattempted"
                        ? "bg-surface-2 text-ink-primary border-hairline-strong"
                        : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                    }`}
                  >
                    Not Attempted ({bookletData?.summary?.not_attempted_count || 0})
                  </button>
                </div>

                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
                  <input
                    type="text"
                    placeholder="Filter by question, remark, evaluator..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-lg border border-hairline bg-surface-2 pl-8 pr-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-emerald/60 focus:outline-none"
                  />
                </div>
              </div>

              {/* Questions Table / List */}
              <div className="flex-1 overflow-y-auto divide-y divide-hairline">
                {filteredQuestions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-ink-muted">
                    No questions match your current filter.
                  </div>
                ) : (
                  filteredQuestions.map((q) => {
                    const isFullMarks =
                      !q.not_attempted && q.obtained_marks !== null && q.obtained_marks >= q.max_marks;
                    const isZero =
                      !q.not_attempted && q.obtained_marks !== null && q.obtained_marks === 0;

                    return (
                      <div
                        key={q.question_no}
                        className="p-3.5 hover:bg-surface-2/60 transition-colors space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-ink-primary">
                              Q{q.question_no}
                            </span>
                            <span className="text-ink-muted font-mono text-[11px]">
                              Max: {q.max_marks}
                            </span>
                          </div>

                          <div>
                            {q.not_attempted ? (
                              <span className="rounded bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ink-muted border border-hairline">
                                Not Attempted
                              </span>
                            ) : (
                              <span
                                className={`font-mono font-bold text-sm px-2 py-0.5 rounded border ${
                                  isFullMarks
                                    ? "bg-emerald/10 text-emerald border-emerald/30"
                                    : isZero
                                    ? "bg-amber-500/10 text-amber-500 border-amber-500/30"
                                    : "bg-brass/10 text-brass border-brass/30"
                                }`}
                              >
                                {q.obtained_marks} / {q.max_marks}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Evaluator remarks if present */}
                        {q.remarks && (
                          <div className="rounded-lg border border-brass/30 bg-brass/5 p-2 text-ink-secondary text-[11px] leading-relaxed">
                            <span className="font-semibold text-brass">Remarks:</span>{" "}
                            <span>{q.remarks}</span>
                          </div>
                        )}

                        {/* Evaluator identity badge */}
                        {(q.evaluator_name || q.evaluator_uniid) && (
                          <div className="flex items-center justify-between text-[10px] text-ink-muted font-mono pt-1">
                            <span>Evaluator: {q.evaluator_name || "—"}</span>
                            {q.evaluator_uniid && <span>UniID: {q.evaluator_uniid}</span>}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Scorecard Footer Tip */}
              <div className="p-3 border-t border-hairline bg-surface-2/40 text-[11px] text-ink-muted flex items-center justify-between">
                <span>Shortcuts: ←/→ (Page) • F (Fullscreen) • M (Toggle Marks) • +/- (Zoom) • R (Rotate)</span>
                <span className="font-mono">EasyKLERP Exam Cell</span>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
