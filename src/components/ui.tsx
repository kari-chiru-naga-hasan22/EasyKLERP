import React, { useEffect, useId, useLayoutEffect, useRef } from "react";
import { AlertTriangle, Info, X } from "lucide-react";
import type { AttendanceStatus } from "@/lib/types";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

const BUTTON_LOOKS = {
  primary: "bg-accent text-accent-fg hover:bg-accent/90",
  secondary: "border border-hairline-strong text-ink-primary hover:border-ink-primary hover:bg-ink-primary hover:text-canvas",
  quiet: "text-ink-secondary hover:bg-surface-2 hover:text-ink-primary",
  danger: "border border-status-danger/50 text-status-danger hover:bg-status-danger/10",
};
type ButtonLook = keyof typeof BUTTON_LOOKS;

export const buttonClass = (look: ButtonLook = "secondary", extra = "") =>
  cx(
    "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 md:min-h-[38px]",
    BUTTON_LOOKS[look],
    extra
  );

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  look?: ButtonLook;
}
export const Button: React.FC<ButtonProps> = ({ look = "secondary", className = "", ...rest }) => (
  <button type="button" className={buttonClass(look, className)} {...rest} />
);

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
}
export const IconButton: React.FC<IconButtonProps> = ({ label, className = "", ...rest }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={cx(
      "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-2 hover:text-ink-primary disabled:opacity-40 md:h-[38px] md:w-[38px]",
      className
    )}
    {...rest}
  />
);

export const PageTitle: React.FC<{ title: string; note?: React.ReactNode; children?: React.ReactNode }> = ({
  title,
  note,
  children,
}) => (
  <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
    <div className="min-w-0">
      <h1 className="display text-ink-primary">{title}</h1>
      {note && <p className="mt-3 max-w-prose text-base text-ink-secondary">{note}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </header>
);

/** One level of grouping. Never put a panel in a panel. */
export const Panel: React.FC<{
  title?: React.ReactNode;
  note?: React.ReactNode;
  action?: React.ReactNode;
  /** The content brings its own padding, for example a list. */
  flush?: boolean;
  id?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ title, note, action, flush = false, id, className = "", children }) => (
  <section id={id} className={cx("panel", className)}>
    {(title || action) && (
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 md:px-5">
        <div className="min-w-0">
          {title && <h2 className="text-xl font-medium tracking-[-0.02em] text-ink-primary">{title}</h2>}
          {note && <p className="mt-0.5 text-sm text-ink-secondary">{note}</p>}
        </div>
        {action}
      </div>
    )}
    <div className={flush ? cx(Boolean(title || action) && "mt-3") : "p-4 md:p-5"}>{children}</div>
  </section>
);

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  fill = false,
}: {
  label: string;
  value: T;
  options: { id: T; label: React.ReactNode }[];
  onChange: (next: T) => void;
  /** Equal parts over the full width. */
  fill?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={cx("flex max-w-full gap-1 overflow-x-auto scroll-quiet rounded-full bg-surface-2 p-1", fill ? "w-full" : "w-fit")}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx(
            "min-h-[38px] whitespace-nowrap rounded-full text-sm transition-colors md:min-h-[32px]",
            fill ? "min-w-0 flex-1 px-1" : "shrink-0 px-4",
            value === o.id
              ? "bg-accent font-medium text-accent-fg"
              : "text-ink-secondary hover:text-accent"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const inputClass =
  "min-h-[44px] w-full rounded-lg border border-hairline-strong bg-surface-1 px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-50 md:min-h-[38px]";

/** A label with its input. The child gets the id, so tapping the label works. */
export const Field: React.FC<{ label: string; hint?: React.ReactNode; className?: string; children: React.ReactElement }> = ({
  label,
  hint,
  className = "",
  children,
}) => {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-ink-secondary">
        {label}
      </label>
      {React.cloneElement(children, { id, className: cx(inputClass, children.props.className) })}
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
};

export const Switch: React.FC<{
  label: React.ReactNode;
  hint?: React.ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, hint, checked, onChange }) => {
  const id = useId();
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-4">
      <label htmlFor={id} className="cursor-pointer text-sm text-ink-primary">
        {label}
        {hint && <span className="block text-xs text-ink-secondary">{hint}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative h-7 w-12 shrink-0 rounded-full border transition-colors",
          checked ? "border-accent bg-accent" : "border-hairline-strong bg-surface-2"
        )}
      >
        <span
          className={cx(
            "absolute left-0.5 top-0.5 h-[22px] w-[22px] rounded-full transition-transform",
            checked ? "translate-x-5 bg-accent-fg" : "bg-ink-secondary"
          )}
        />
      </button>
    </div>
  );
};

const DIALOG_WIDTHS = { sm: "md:max-w-md", md: "md:max-w-2xl", lg: "md:max-w-5xl", full: "md:max-w-[96vw]" };

/**
 * A window over the page: a sheet from the bottom on phones, centred on larger screens.
 * The browser keeps the focus inside, closes it with Esc and gives the focus back afterwards.
 */
export const Dialog: React.FC<{
  title: React.ReactNode;
  note?: React.ReactNode;
  onClose: () => void;
  size?: keyof typeof DIALOG_WIDTHS;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  flush?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ title, note, onClose, size = "md", actions, footer, flush = false, className = "", children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.open) el.showModal();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
      el.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        // A cancelled file picker inside the dialog bubbles up here as well
        if (e.target !== ref.current) return;
        e.preventDefault();
        onClose();
      }}
      onClose={(e) => {
        if (e.target === ref.current && !ref.current?.open) onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        "mx-auto mb-0 mt-auto w-full max-w-full bg-transparent p-0 text-ink-primary md:my-auto md:px-4",
        DIALOG_WIDTHS[size]
      )}
    >
      <div
        className={cx(
          "flex flex-col overflow-hidden rounded-t-2xl border border-hairline bg-surface-1 md:rounded-2xl",
          size === "full" ? "h-[96dvh] md:h-[94dvh]" : "max-h-[92dvh] md:max-h-[88dvh]",
          className
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-hairline py-2 pl-4 pr-2 md:pl-5">
          <div className="min-w-0 py-1.5">
            <h2 id={titleId} className="text-xl font-medium tracking-[-0.02em]">
              {title}
            </h2>
            {note && <p className="text-sm text-ink-secondary">{note}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {actions}
            <IconButton label="Close" onClick={onClose}>
              <X className="h-5 w-5" />
            </IconButton>
          </div>
        </div>
        <div className={cx("min-h-0 flex-1 overflow-y-auto", !flush && "p-4 md:p-5")}>{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
};

export const STATUS_TEXT: Record<AttendanceStatus, string> = {
  safe: "text-status-safe",
  warn: "text-status-warn",
  danger: "text-status-danger",
  none: "text-ink-muted",
};

/** Attendance on a line from 0 to 100 with marks at 75 and 85. `after` is the value once classes are skipped. */
export const Meter: React.FC<{ value: number | null; status: AttendanceStatus; after?: number | null; className?: string }> = ({
  value,
  status,
  after = null,
  className = "",
}) => {
  const shown = Math.min(100, Math.max(0, value ?? 0));
  const kept = after === null ? shown : Math.min(shown, Math.max(0, after));
  // A loss of one point still has to be visible
  const lost = kept < shown ? Math.max(shown - kept, 2) : 0;
  return (
    <div
      role="img"
      aria-label={
        value === null
          ? "No class counted yet"
          : `${value} percent${lost ? `, ${after} percent after skipping` : ""}. Marks at 75 and 85.`
      }
      className={cx("relative h-1.5 w-full", status === "safe" ? "text-accent" : STATUS_TEXT[status], className)}
    >
      <div className="absolute inset-0 flex overflow-hidden rounded-full bg-surface-2">
        <div className="h-full bg-current transition-[width] duration-200" style={{ width: `${shown - lost}%` }} />
        {lost > 0 && <div className="meter-skip h-full" style={{ width: `${lost}%` }} />}
      </div>
      {[75, 85].map((mark) => (
        <span
          key={mark}
          className="absolute -bottom-[3px] -top-[3px] w-0.5 rounded-full bg-ink-primary ring-1 ring-surface-1"
          style={{ left: `${mark}%` }}
        />
      ))}
    </div>
  );
};

const NOTICE_LOOKS = {
  info: "border-hairline-strong bg-surface-2 text-ink-primary",
  warn: "border-status-warn/40 bg-status-warn/10 text-ink-primary",
  danger: "border-status-danger/40 bg-status-danger/10 text-ink-primary",
};
export const Notice: React.FC<{
  tone?: keyof typeof NOTICE_LOOKS;
  title?: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?: () => void;
  children?: React.ReactNode;
}> = ({ tone = "info", title, action, onDismiss, children }) => (
  <div className={cx("flex items-start gap-3 rounded-lg border px-4 py-3 text-sm", NOTICE_LOOKS[tone])}>
    {tone === "info" ? (
      <Info className="mt-0.5 h-[18px] w-[18px] shrink-0 text-ink-secondary" aria-hidden />
    ) : (
      <AlertTriangle
        className={cx("mt-0.5 h-[18px] w-[18px] shrink-0", tone === "warn" ? "text-status-warn" : "text-status-danger")}
        aria-hidden
      />
    )}
    <div className="min-w-0 flex-1">
      {title && <p className="font-medium">{title}</p>}
      {children && <div className={cx(Boolean(title) && "mt-0.5 text-ink-secondary")}>{children}</div>}
      {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
    </div>
    {onDismiss && (
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className="-my-2 -mr-3 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:text-ink-primary"
      >
        <X className="h-4 w-4" />
      </button>
    )}
  </div>
);

export const Empty: React.FC<{ title: string; children?: React.ReactNode; action?: React.ReactNode }> = ({
  title,
  children,
  action,
}) => (
  <div className="px-4 py-8 md:px-5">
    <p className="section-title text-ink-primary">{title}</p>
    {children && <div className="mt-1 max-w-prose text-sm text-ink-secondary">{children}</div>}
    {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
  </div>
);

/** A number with its name, for a short row of figures. */
export const Figure: React.FC<{ label: string; tone?: AttendanceStatus; note?: React.ReactNode; children: React.ReactNode }> = ({
  label,
  tone,
  note,
  children,
}) => (
  <div className="min-w-0">
    <dt className="text-xs text-ink-secondary">{label}</dt>
    <dd className={cx("figure mt-0.5 text-2xl", tone ? (tone === "safe" ? "text-accent" : STATUS_TEXT[tone]) : "text-ink-primary")}>{children}</dd>
    {note && <dd className="text-xs text-ink-secondary">{note}</dd>}
  </div>
);

/** Calls the handler for a key, except while the student types. */
export function useKey(key: string, handler: () => void, active = true): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Letters typed in a field are text, but Escape always closes
      if (key !== "Escape" && el?.closest("input, textarea, select")) return;
      if (e.key.toLowerCase() === key.toLowerCase()) {
        e.preventDefault();
        latest.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, active]);
}
