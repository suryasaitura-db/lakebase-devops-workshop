import { motion, type HTMLMotionProps } from "framer-motion";
import {
  Ban,
  CircleCheck,
  CircleDot,
  Database,
  FlaskConical,
  Inbox,
  RefreshCw,
  Timer,
  TriangleExclamationPoint,
} from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { type ActionStatus, ApiError, type DataSource, STATUS_LABEL } from "../api";
import { errorMessage } from "../lib/useAsync";

/* ----------------------------------------------------------------------------- motion grammar */

export const enter = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, ease: "easeOut" as const },
};
export const hoverSpring = { type: "spring" as const, stiffness: 520, damping: 30 };

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/* ----------------------------------------------------------------------------- layout */

export function Card({ className, children, ...rest }: HTMLMotionProps<"div"> & { className?: string }) {
  return (
    <motion.div
      {...enter}
      {...rest}
      className={cx("rounded-xl border border-border bg-card text-card-foreground shadow-sm", className)}
    >
      {children}
    </motion.div>
  );
}

export function PageHeader({
  title,
  subtitle,
  icon,
  source,
  sourceReason,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  source?: DataSource;
  sourceReason?: string | null;
  actions?: ReactNode;
}) {
  return (
    <motion.header {...enter} className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <div className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-ui-2xl font-extrabold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 max-w-3xl text-ui-md text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {source && <SourcePill source={source} reason={sourceReason} label="Data source" />}
        {actions}
      </div>
    </motion.header>
  );
}

export function SectionTitle({ title, hint, right }: { title: string; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-ui-lg font-bold">{title}</h2>
        {hint && <p className="text-ui-sm text-muted-foreground">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

/* ----------------------------------------------------------------------------- pills & badges */

export function Tooltip({ text, children }: { text?: string | null; children: ReactNode }) {
  if (!text) return <>{children}</>;
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 top-full z-50 mt-2 w-max max-w-[280px] rounded-md border border-border bg-popover px-2.5 py-1.5 text-ui-sm text-popover-foreground opacity-0 shadow-lg transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

/** Where this data came from: teal "Lakebase", or amber "Synthetic" with the reason as tooltip. */
export function SourcePill({
  source,
  reason,
  label = "Source",
  compact = false,
}: {
  source: DataSource | undefined;
  reason?: string | null;
  label?: string;
  compact?: boolean;
}) {
  if (!source) return null;
  const synthetic = source === "synthetic";
  const text = synthetic ? "Synthetic" : "Lakebase";
  const tip = synthetic ? `Synthetic fallback data — ${reason || "Lakebase is unavailable"}` : "Live data read from Lakebase Postgres";
  return (
    <Tooltip text={tip}>
      <span
        tabIndex={0}
        data-testid="source-pill"
        data-source={source}
        aria-label={`${label}: ${text}${synthetic && reason ? ` (${reason})` : ""}`}
        className={cx(
          "inline-flex items-center gap-1.5 rounded-full border font-semibold",
          compact ? "px-2 py-0.5 text-ui-xs" : "px-2.5 py-1 text-ui-sm",
          synthetic ? "border-warning/40 bg-warning/12 text-warning" : "border-teal/40 bg-teal/12 text-teal",
        )}
      >
        {synthetic ? <FlaskConical size={13} aria-hidden /> : <Database size={13} aria-hidden />}
        {text}
      </span>
    </Tooltip>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
  title,
}: {
  children: ReactNode;
  tone?: "neutral" | "teal" | "success" | "warning" | "destructive" | "info" | "primary";
  className?: string;
  title?: string;
}) {
  const tones: Record<string, string> = {
    neutral: "border-border bg-muted text-muted-foreground",
    teal: "border-teal/40 bg-teal/12 text-teal",
    success: "border-success/40 bg-success/12 text-success",
    warning: "border-warning/40 bg-warning/12 text-warning",
    destructive: "border-destructive/40 bg-destructive/12 text-destructive",
    info: "border-info/40 bg-info/12 text-info",
    primary: "border-primary/40 bg-primary/12 text-primary",
  };
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-ui-xs font-semibold",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const STATUS_META: Record<ActionStatus, { color: string; icon: typeof CircleDot }> = {
  open: { color: "--status-open", icon: CircleDot },
  in_progress: { color: "--status-progress", icon: Timer },
  blocked: { color: "--status-blocked", icon: Ban },
  done: { color: "--status-done", icon: CircleCheck },
};

export function statusColor(s: ActionStatus): string {
  return `hsl(var(${STATUS_META[s].color}))`;
}

/** Status ships with icon + label, never color alone. */
export function StatusBadge({ status }: { status: ActionStatus }) {
  const m = STATUS_META[status] ?? STATUS_META.open;
  const Icon = m.icon;
  return (
    <span
      data-testid="status-badge"
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-ui-xs font-semibold"
      style={{
        color: `hsl(var(${m.color}))`,
        borderColor: `hsl(var(${m.color}) / 0.4)`,
        background: `hsl(var(${m.color}) / 0.12)`,
      }}
    >
      <Icon size={12} aria-hidden />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

/* ----------------------------------------------------------------------------- states */

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cx("relative overflow-hidden rounded-md bg-muted", className)}
    >
      <div
        className="absolute inset-0 -translate-x-full bg-linear-to-r from-transparent via-foreground/6 to-transparent"
        style={{ animation: "shimmer 1.6s infinite" }}
      />
    </div>
  );
}

export function LoadingBlock({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} data-testid="loading" className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={cx("h-10", i % 3 === 2 ? "w-2/3" : "w-full")} />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  icon,
  action,
}: {
  title: string;
  hint?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <motion.div
      {...enter}
      data-testid="empty-state"
      className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-6 py-10 text-center"
    >
      <div className="grid h-11 w-11 place-items-center rounded-full bg-muted text-muted-foreground">
        {icon ?? <Inbox size={20} aria-hidden />}
      </div>
      <div className="text-ui-md font-semibold">{title}</div>
      {hint && <div className="max-w-md text-ui-sm text-muted-foreground">{hint}</div>}
      {action && <div className="mt-2">{action}</div>}
    </motion.div>
  );
}

/** Visible error with the real message and a retry — never a blank page. */
export function ErrorBanner({ error, title, onRetry }: { error: unknown; title?: string; onRetry?: () => void }) {
  const status = error instanceof ApiError ? error.status : undefined;
  return (
    <motion.div
      {...enter}
      role="alert"
      data-testid="error-banner"
      className="flex flex-wrap items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/8 p-4"
    >
      <TriangleExclamationPoint size={20} className="mt-0.5 shrink-0 text-destructive" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-ui-md font-semibold">{title ?? "Couldn't load this data"}</div>
        <div className="mt-0.5 break-words text-ui-sm text-muted-foreground">
          {errorMessage(error)}
          {status === 0 && " — is the backend running?"}
        </div>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden /> Retry
        </Button>
      )}
    </motion.div>
  );
}

/* ----------------------------------------------------------------------------- controls */

export function Button({
  variant = "primary",
  size = "md",
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "outline" | "ghost"; size?: "sm" | "md" }) {
  const variants = {
    primary:
      "bg-linear-to-b from-primary to-[hsl(var(--db-orange))] text-primary-foreground shadow-sm shadow-primary/20 hover:brightness-110 disabled:opacity-50",
    outline: "border border-border bg-card hover:bg-muted disabled:opacity-50",
    ghost: "hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-50",
  };
  const sizes = { sm: "h-8 px-3 text-ui-sm", md: "h-9 px-4 text-ui-base" };
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-[filter,background-color,color] disabled:cursor-not-allowed",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {children}
    </button>
  );
}

export const inputClass =
  "h-9 w-full rounded-lg border border-input bg-background px-3 text-ui-base text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-2 focus-visible:outline-ring";

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={htmlFor} className="text-ui-sm font-semibold text-muted-foreground">
        {label}
      </label>
      {children}
      {hint && <span className="text-ui-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx("font-mono text-[0.92em]", className)}>{children}</span>;
}
