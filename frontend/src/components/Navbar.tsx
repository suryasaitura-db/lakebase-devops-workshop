import { AnimatePresence, motion } from "framer-motion";
import { Menu, Moon, RefreshCw, Sun, TriangleExclamationPoint } from "lucide-react";
import { Link } from "react-router-dom";
import { IS_MOCK } from "../api";
import { useMeta } from "../lib/meta";
import { useTheme } from "../lib/theme";
import { BranchChip, EnvironmentPill } from "./EnvironmentPill";
import { Skeleton, SourcePill, Tooltip } from "./ui";

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      data-testid="theme-toggle"
      className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={theme}
          initial={{ rotate: -90, opacity: 0, scale: 0.6 }}
          animate={{ rotate: 0, opacity: 1, scale: 1 }}
          exit={{ rotate: 90, opacity: 0, scale: 0.6 }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
          className="grid place-items-center"
        >
          {theme === "dark" ? <Moon size={16} aria-hidden /> : <Sun size={16} aria-hidden />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

export default function Navbar({ onMenu }: { onMenu: () => void }) {
  const { meta, loading, error, reload } = useMeta();

  return (
    <header
      data-testid="navbar"
      className="z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/85 px-3 backdrop-blur md:px-4"
    >
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open navigation"
        className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
      >
        <Menu size={18} aria-hidden />
      </button>

      <Link to="/" className="flex shrink-0 items-center gap-2.5 rounded-lg pr-1" aria-label="Action Tracker home">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-linear-to-br from-[hsl(var(--db-lava))] to-[hsl(var(--db-orange))] shadow-md shadow-primary/25">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
            <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="white" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="hidden leading-tight sm:block">
          <span className="block text-ui-md font-extrabold tracking-tight">Action Tracker</span>
          <span className="block text-ui-xs text-muted-foreground">Lakebase DevOps workshop</span>
        </span>
      </Link>

      <div className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />

      {/* Environment + database branch: the workshop's "where am I" signal. */}
      <div className="flex min-w-0 items-center gap-2" data-testid="env-cluster">
        {meta ? (
          <>
            <EnvironmentPill meta={meta} />
            {meta.lakebase?.branch && (
              <span className="hidden sm:inline-flex">
                <BranchChip branch={meta.lakebase.branch} />
              </span>
            )}
          </>
        ) : loading ? (
          <>
            <Skeleton className="h-7 w-28 rounded-full" />
            <Skeleton className="hidden h-6 w-32 sm:block" />
          </>
        ) : error ? (
          <button
            type="button"
            onClick={reload}
            className="inline-flex items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-3 py-1 text-ui-sm font-semibold text-destructive"
            title="Couldn't reach /api/meta — click to retry"
          >
            <TriangleExclamationPoint size={13} aria-hidden /> Environment unknown <RefreshCw size={12} aria-hidden />
          </button>
        ) : null}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {IS_MOCK && (
          <Tooltip text="VITE_MOCK=1 — every API call is answered by src/mocks.ts fixtures">
            <span
              tabIndex={0}
              className="hidden rounded-md border border-dashed border-muted-foreground/50 px-2 py-0.5 font-mono text-ui-xs text-muted-foreground lg:inline"
            >
              mock api
            </span>
          </Tooltip>
        )}
        {meta && (
          <span className="hidden sm:inline-flex">
            <SourcePill source={meta.source} reason={meta.source_reason} label="App data source" />
          </span>
        )}
        {meta && (
          <span className="hidden text-right font-mono text-ui-xs leading-tight text-muted-foreground md:block" data-testid="version">
            v{meta.version}
            <br />
            <span title="git commit deployed">{meta.git_sha}</span>
          </span>
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}
