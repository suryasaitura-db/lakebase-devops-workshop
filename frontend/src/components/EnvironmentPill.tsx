import { GitBranch, Laptop, Radio, Rocket } from "lucide-react";
import type { Environment, Meta } from "../api";
import { cx } from "./ui";

// Workshop teaching point: it must be obvious which environment — and which Lakebase branch — the app
// is bound to. PRODUCTION = green, PREVIEW · <id> = amber, LOCAL = blue.

const ENV_STYLE: Record<Environment, { label: string; tone: string; dot: string; icon: typeof Rocket }> = {
  production: { label: "PRODUCTION", tone: "border-success/50 bg-success/14 text-success", dot: "bg-success", icon: Rocket },
  preview: { label: "PREVIEW", tone: "border-warning/50 bg-warning/14 text-warning", dot: "bg-warning", icon: Radio },
  local: { label: "LOCAL", tone: "border-info/50 bg-info/14 text-info", dot: "bg-info", icon: Laptop },
};

export function environmentLabel(env: Environment, previewId?: string | null): string {
  const s = ENV_STYLE[env] ?? ENV_STYLE.local;
  return env === "preview" && previewId ? `${s.label} · ${previewId}` : s.label;
}

export function EnvironmentPill({ meta, className }: { meta: Pick<Meta, "environment" | "preview_id">; className?: string }) {
  const env: Environment = ENV_STYLE[meta.environment] ? meta.environment : "local";
  const s = ENV_STYLE[env];
  const Icon = s.icon;
  const label = environmentLabel(env, meta.preview_id);
  return (
    <span
      data-testid="env-pill"
      data-env={env}
      aria-label={`Environment: ${label}`}
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-ui-sm font-extrabold tracking-wide",
        s.tone,
        className,
      )}
    >
      <span className="relative flex h-2 w-2" aria-hidden>
        <span className={cx("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", s.dot)} />
        <span className={cx("relative inline-flex h-2 w-2 rounded-full", s.dot)} />
      </span>
      <Icon size={13} aria-hidden />
      {label}
    </span>
  );
}

export function BranchChip({ branch, className }: { branch: string; className?: string }) {
  return (
    <span
      data-testid="branch-chip"
      title="The Lakebase branch this app's database connection is bound to"
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-teal/40 bg-teal/10 px-2 py-0.5 font-mono text-ui-xs text-teal",
        className,
      )}
    >
      <GitBranch size={12} aria-hidden />
      branch: <span className="font-semibold">{branch}</span>
    </span>
  );
}
