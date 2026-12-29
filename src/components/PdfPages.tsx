import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Contrast,
  Download,
  Maximize2,
  MoveHorizontal,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { fetchPdf } from "@/lib/pdfFile";
import { Button } from "./ui";

export type PdfFitMode = "page" | "width" | "custom";

interface PdfPagesProps {
  url: string;
  title: string;
  fileName: string;
  /** Optional title rendered inside the single slim toolbar (e.g. full-viewport booklet modal). */
  headerTitle?: React.ReactNode;
  /** Optional muted subtitle rendered next to headerTitle on wider screens. */
  headerNote?: React.ReactNode;
  /** Optional extra buttons appended to the right side of the slim toolbar. */
  extraActions?: React.ReactNode;
  /** Default scaling mode: "page" fits the entire page height & width at once. */
  defaultFitMode?: "page" | "width";
}

const CUSTOM_ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const FIT_PAD_PX = 24;

/** Draws a PDF page by page with default Fit Page scaling so the full sheet fits without cropping. */
export const PdfPages: React.FC<PdfPagesProps> = ({
  url,
  title,
  fileName,
  headerTitle,
  headerNote,
  extraActions,
  defaultFitMode = "page",
}) => {
  const [attempt, setAttempt] = useState(0);
  const [share, setShare] = useState(0);
  const [error, setError] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [fitMode, setFitMode] = useState<PdfFitMode>(defaultFitMode);
  const [customZoom, setCustomZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [inverted, setInverted] = useState(false);
  const [page, setPage] = useState(1);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    let blobUrl = "";
    let loaded: PDFDocumentProxy | null = null;
    setShare(0);
    setError("");
    setDoc(null);
    setFileUrl("");
    setPage(1);

    (async () => {
      const bytes = await fetchPdf(url, setShare, abort.signal);
      if (abort.signal.aborted) return;
      blobUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      setFileUrl(blobUrl);
      const [pdfjs, worker] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
      ]);
      if (abort.signal.aborted) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      loaded = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
      if (abort.signal.aborted) void loaded.destroy();
      else setDoc(loaded);
    })().catch((err: unknown) => {
      if (abort.signal.aborted) return;
      setError(
        blobUrl
          ? "This file could not be shown here. Save it and open it with another app."
          : err instanceof Error
            ? err.message
            : "The file could not be loaded. Try again in a moment."
      );
    });

    return () => {
      abort.abort();
      void loaded?.destroy();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [url, attempt]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      setContainerSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  const totalPages = doc?.numPages ?? 0;
  const isSinglePage = fitMode === "page";

  const goToPage = useCallback(
    (next: number) => {
      if (!doc) return;
      const clamped = Math.min(doc.numPages, Math.max(1, next));
      setPage(clamped);
      if (!isSinglePage && scroller.current) {
        const el = scroller.current.querySelector<HTMLElement>(`[data-page="${clamped}"]`);
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [doc, isSinglePage]
  );

  const zoomOut = useCallback(() => {
    setFitMode("custom");
    setCustomZoom((prev) => {
      const idx = CUSTOM_ZOOMS.findIndex((z) => z >= prev);
      const nextIdx = idx <= 0 ? 0 : idx - 1;
      return CUSTOM_ZOOMS[nextIdx];
    });
  }, []);

  const zoomIn = useCallback(() => {
    setFitMode("custom");
    setCustomZoom((prev) => {
      const idx = CUSTOM_ZOOMS.findIndex((z) => z > prev);
      return idx === -1 ? CUSTOM_ZOOMS[CUSTOM_ZOOMS.length - 1] : CUSTOM_ZOOMS[idx];
    });
  }, []);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || target?.closest("input, textarea, select")) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToPage(page - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goToPage(page + 1);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        zoomOut();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, page, goToPage, zoomIn, zoomOut]);

  const onScroll = () => {
    if (isSinglePage) return;
    const el = scroller.current;
    if (!el) return;
    const middle = el.scrollTop + el.clientHeight / 2;
    let current = 1;
    el.querySelectorAll<HTMLElement>("[data-page]").forEach((p) => {
      if (p.offsetTop <= middle) current = Number(p.dataset.page);
    });
    setPage(current);
  };

  const toolBtnClass =
    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-surface-2 hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-35";

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      {/* Single Slim Header / Toolbar (~48px) */}
      <div className="flex min-h-[48px] shrink-0 items-center gap-1.5 overflow-x-auto scroll-quiet border-b border-hairline bg-surface-1 px-2.5 py-1.5 md:px-3">
        {(headerTitle || headerNote) && (
          <div className="mr-2 flex min-w-0 flex-1 items-baseline gap-2">
            {headerTitle && (
              <h2 className="truncate text-sm font-semibold tracking-[-0.01em] text-ink-primary">
                {headerTitle}
              </h2>
            )}
            {headerNote && (
              <span className="hidden truncate text-xs text-ink-secondary md:inline">
                {headerNote}
              </span>
            )}
          </div>
        )}

        <div className={`flex shrink-0 items-center gap-1 ${!headerTitle && !headerNote ? "w-full" : ""}`}>
          {/* Page Navigation */}
          <div className={`flex shrink-0 items-center gap-0.5 ${!headerTitle && !headerNote ? "mr-auto" : "mr-1"}`}>
            <button
              type="button"
              aria-label="Previous page"
              title="Previous page (Left arrow)"
              disabled={!doc || page <= 1}
              onClick={() => goToPage(page - 1)}
              className={toolBtnClass}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[4.5rem] text-center text-xs font-medium tabular-nums text-ink-secondary" aria-live="polite">
              {doc ? `Page ${page} / ${totalPages}` : "—"}
            </span>
            <button
              type="button"
              aria-label="Next page"
              title="Next page (Right arrow)"
              disabled={!doc || page >= totalPages}
              onClick={() => goToPage(page + 1)}
              className={toolBtnClass}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <span className="hidden h-4 w-px bg-hairline sm:inline-block" aria-hidden />

          {/* Fit Page / Fit Width Toggle */}
          <div className="flex shrink-0 items-center rounded-lg border border-hairline bg-surface-2/60 p-0.5">
            <button
              type="button"
              aria-pressed={fitMode === "page"}
              disabled={!doc}
              onClick={() => setFitMode("page")}
              title="Fit entire page on screen"
              className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors disabled:opacity-40 ${
                fitMode === "page"
                  ? "bg-accent text-accent-fg"
                  : "text-ink-secondary hover:text-ink-primary"
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden sm:inline">Fit Page</span>
            </button>
            <button
              type="button"
              aria-pressed={fitMode === "width"}
              disabled={!doc}
              onClick={() => setFitMode("width")}
              title="Fit to width and scroll"
              className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors disabled:opacity-40 ${
                fitMode === "width"
                  ? "bg-accent text-accent-fg"
                  : "text-ink-secondary hover:text-ink-primary"
              }`}
            >
              <MoveHorizontal className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden sm:inline">Fit Width</span>
            </button>
          </div>

          {/* Zoom Controls */}
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out (-)"
            disabled={!doc || (fitMode === "custom" && customZoom <= CUSTOM_ZOOMS[0])}
            onClick={zoomOut}
            className={toolBtnClass}
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in (+)"
            disabled={!doc || (fitMode === "custom" && customZoom >= CUSTOM_ZOOMS[CUSTOM_ZOOMS.length - 1])}
            onClick={zoomIn}
            className={toolBtnClass}
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          {/* Rotate */}
          <button
            type="button"
            aria-label="Rotate 90 degrees"
            title="Rotate 90°"
            disabled={!doc}
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className={toolBtnClass}
          >
            <RotateCw className="h-4 w-4" />
          </button>

          {/* Invert / High Contrast */}
          <button
            type="button"
            aria-label="Invert colours, for faint pencil"
            title="Invert colours"
            aria-pressed={inverted}
            disabled={!doc}
            onClick={() => setInverted((v) => !v)}
            className={`${toolBtnClass} ${inverted ? "bg-surface-2 text-ink-primary" : ""}`}
          >
            <Contrast className="h-4 w-4" />
          </button>

          {/* Download */}
          {fileUrl && (
            <a
              href={fileUrl}
              download={fileName}
              aria-label="Save the PDF"
              title="Download PDF"
              className={toolBtnClass}
            >
              <Download className="h-4 w-4" />
            </a>
          )}

          {extraActions && (
            <>
              <span className="h-4 w-px bg-hairline" aria-hidden />
              {extraActions}
            </>
          )}
        </div>
      </div>

      {/* Viewer Canvas Area */}
      <div
        ref={scroller}
        onScroll={onScroll}
        tabIndex={0}
        role="region"
        aria-label={title}
        className={`relative min-h-0 flex-1 bg-canvas ${
          isSinglePage ? "flex items-center justify-center overflow-hidden p-3" : "overflow-auto p-3"
        }`}
      >
        {error ? (
          <div className="m-auto max-w-md p-6 text-center">
            <p className="font-medium text-ink-primary">{error}</p>
            <Button className="mt-4" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : !doc ? (
          <div className="m-auto w-full max-w-xs p-6" role="status">
            <p className="text-sm text-ink-secondary">
              {share > 0 && share < 1 ? `Loading, ${Math.round(share * 100)}%` : "Loading"}
            </p>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full bg-accent ${share ? "transition-[width]" : "animate-indeterminate"}`}
                style={share ? { width: `${share * 100}%` } : undefined}
              />
            </div>
          </div>
        ) : isSinglePage ? (
          <PdfPage
            key={`single-${page}`}
            doc={doc}
            number={page}
            fitMode={fitMode}
            customZoom={customZoom}
            containerWidth={containerSize.width}
            containerHeight={containerSize.height}
            rotation={rotation}
            inverted={inverted}
            root={scroller}
            eager
          />
        ) : (
          <div className="mx-auto w-fit space-y-3">
            {Array.from({ length: doc.numPages }, (_, i) => (
              <PdfPage
                key={i}
                doc={doc}
                number={i + 1}
                fitMode={fitMode}
                customZoom={customZoom}
                containerWidth={containerSize.width}
                containerHeight={containerSize.height}
                rotation={rotation}
                inverted={inverted}
                root={scroller}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface PdfPageProps {
  doc: PDFDocumentProxy;
  number: number;
  fitMode: PdfFitMode;
  customZoom: number;
  containerWidth: number;
  containerHeight: number;
  rotation: number;
  inverted: boolean;
  root: React.RefObject<HTMLDivElement>;
  eager?: boolean;
}

/** Renders a single PDF page scaled sharply to fit viewport height/width or custom zoom. */
const PdfPage: React.FC<PdfPageProps> = ({
  doc,
  number,
  fitMode,
  customZoom,
  containerWidth,
  containerHeight,
  rotation,
  inverted,
  root,
  eager = false,
}) => {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(eager);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState<PDFPageProxy | null>(null);

  useEffect(() => {
    if (eager) {
      setNear(true);
      return;
    }
    const watcher = new IntersectionObserver(
      (entries) => setNear(entries[entries.length - 1].isIntersecting),
      { root: root.current, rootMargin: "100% 0px" }
    );
    if (box.current) watcher.observe(box.current);
    return () => watcher.disconnect();
  }, [root, eager]);

  useEffect(() => {
    if (!near || page) return;
    let gone = false;
    doc.getPage(number).then(
      (p) => !gone && setPage(p),
      () => !gone && setFailed(true)
    );
    return () => {
      gone = true;
    };
  }, [near, page, doc, number]);

  const sizeAt = useCallback(
    (scale: number) => page?.getViewport({ scale, rotation: (page.rotate + rotation) % 360 }),
    [page, rotation]
  );

  const natural = sizeAt(1);
  const availW = Math.max(120, containerWidth - FIT_PAD_PX);
  const availH = Math.max(120, containerHeight - FIT_PAD_PX);

  let cssWidth = Math.min(availW, 1000);
  let cssHeight = cssWidth * 1.414;

  if (natural) {
    let scale = 1;
    if (fitMode === "page") {
      scale = Math.min(availW / natural.width, availH / natural.height);
    } else if (fitMode === "width") {
      scale = availW / natural.width;
    } else {
      scale = (Math.min(availW, 1000) / natural.width) * customZoom;
    }
    cssWidth = Math.max(1, natural.width * scale);
    cssHeight = Math.max(1, natural.height * scale);
  }

  useEffect(() => {
    const target = canvas.current;
    const base = sizeAt(1);
    if (!near || !page || !target || !base || cssWidth <= 0) return;

    // Cap total pixels (~12M) so high-DPR phones never hit canvas memory limits
    const sharp = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(12_000_000 / Math.max(1, cssWidth * cssHeight))
    );
    const viewport = sizeAt((cssWidth / base.width) * sharp)!;
    target.width = Math.floor(viewport.width);
    target.height = Math.floor(viewport.height);
    const task = page.render({ canvasContext: target.getContext("2d")!, viewport });
    task.promise.catch((err: Error) => {
      if (err?.name !== "RenderingCancelledException") setFailed(true);
    });
    return () => {
      task.cancel();
      target.width = 0;
      target.height = 0;
    };
  }, [near, page, cssWidth, cssHeight, sizeAt]);

  return (
    <div
      ref={box}
      data-page={number}
      className="overflow-hidden rounded-md bg-white shadow-[0_12px_40px_rgb(0_0_0/0.45)]"
      style={{ width: cssWidth, height: cssHeight }}
    >
      {failed ? (
        <p className="p-4 text-sm text-black">Page {number} could not be shown.</p>
      ) : (
        <canvas
          key={rotation}
          ref={canvas}
          role="img"
          aria-label={`Page ${number}`}
          className="h-full w-full"
          style={inverted ? { filter: "invert(1) contrast(1.15)" } : undefined}
        />
      )}
    </div>
  );
};
