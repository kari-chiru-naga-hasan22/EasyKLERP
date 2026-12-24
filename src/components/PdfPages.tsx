import React, { useCallback, useEffect, useRef, useState } from "react";
import { Contrast, Download, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { fetchPdf } from "@/lib/pdfFile";
import { Button, IconButton } from "./ui";

interface PdfPagesProps {
  url: string;
  title: string;
  fileName: string;
}

const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];

/** Draws a PDF page by page. Phones can not show one inside a page by themselves. */
export const PdfPages: React.FC<PdfPagesProps> = ({ url, title, fileName }) => {
  const [attempt, setAttempt] = useState(0);
  const [share, setShare] = useState(0);
  const [error, setError] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [inverted, setInverted] = useState(false);
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(0);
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
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const middle = el.scrollTop + el.clientHeight / 2;
    let current = 1;
    el.querySelectorAll<HTMLElement>("[data-page]").forEach((p) => {
      if (p.offsetTop <= middle) current = Number(p.dataset.page);
    });
    setPage(current);
  };

  const step = ZOOMS.indexOf(zoom);
  const pageWidth = Math.max(0, Math.min(width - 24, 1000)) * zoom;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-hairline px-2 py-1">
        <p className="mr-auto px-2 text-sm tabular-nums text-ink-secondary" aria-live="polite">
          {doc ? `Page ${page} of ${doc.numPages}` : ""}
        </p>
        <IconButton label="Smaller" disabled={!doc || step === 0} onClick={() => setZoom(ZOOMS[step - 1])}>
          <ZoomOut className="h-5 w-5" />
        </IconButton>
        <IconButton label="Larger" disabled={!doc || step === ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[step + 1])}>
          <ZoomIn className="h-5 w-5" />
        </IconButton>
        <IconButton label="Turn the pages" disabled={!doc} onClick={() => setRotation((r) => (r + 90) % 360)}>
          <RotateCw className="h-5 w-5" />
        </IconButton>
        <IconButton
          label="Invert colours, for faint pencil"
          aria-pressed={inverted}
          disabled={!doc}
          className={inverted ? "bg-surface-2 text-ink-primary" : ""}
          onClick={() => setInverted((v) => !v)}
        >
          <Contrast className="h-5 w-5" />
        </IconButton>
        {fileUrl && (
          <a
            href={fileUrl}
            download={fileName}
            aria-label="Save the PDF"
            title="Save the PDF"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-2 hover:text-ink-primary md:h-[38px] md:w-[38px]"
          >
            <Download className="h-5 w-5" />
          </a>
        )}
      </div>

      <div
        ref={scroller}
        onScroll={onScroll}
        tabIndex={0}
        role="region"
        aria-label={title}
        className="relative min-h-0 flex-1 overflow-auto bg-canvas"
      >
        {error ? (
          <div className="p-6">
            <p className="font-medium">{error}</p>
            <Button className="mt-4" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : !doc ? (
          <div className="p-6" role="status">
            <p className="text-sm text-ink-secondary">
              {share > 0 && share < 1 ? `Loading, ${Math.round(share * 100)}%` : "Loading"}
            </p>
            <div className="mt-3 h-1.5 max-w-xs overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full bg-accent ${share ? "transition-[width]" : "animate-indeterminate"}`}
                style={share ? { width: `${share * 100}%` } : undefined}
              />
            </div>
          </div>
        ) : (
          <div className="mx-auto w-fit space-y-3 p-3">
            {Array.from({ length: doc.numPages }, (_, i) => (
              <PdfPage key={i} doc={doc} number={i + 1} width={pageWidth} rotation={rotation} inverted={inverted} root={scroller} />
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
  width: number;
  rotation: number;
  inverted: boolean;
  root: React.RefObject<HTMLDivElement>;
}

/** Only pages near the screen are drawn, or a long scan would fill a phone's memory. */
const PdfPage: React.FC<PdfPageProps> = ({ doc, number, width, rotation, inverted, root }) => {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState<PDFPageProxy | null>(null);

  useEffect(() => {
    const watcher = new IntersectionObserver((entries) => setNear(entries[entries.length - 1].isIntersecting), {
      root: root.current,
      rootMargin: "100% 0px",
    });
    if (box.current) watcher.observe(box.current);
    return () => watcher.disconnect();
  }, [root]);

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
  const height = natural ? (width * natural.height) / natural.width : width * 1.414;

  useEffect(() => {
    const target = canvas.current;
    const base = sizeAt(1);
    if (!near || !page || !target || !base || width <= 0) return;
    // Phones refuse canvases above about 16 million pixels
    const sharp = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(12_000_000 / ((width * width * base.height) / base.width))
    );
    const viewport = sizeAt((width / base.width) * sharp)!;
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
  }, [near, page, width, sizeAt]);

  return (
    <div ref={box} data-page={number} className="overflow-hidden rounded bg-white" style={{ width, height }}>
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
