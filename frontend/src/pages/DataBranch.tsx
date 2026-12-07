import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  Clock,
  Columns3,
  Database,
  ExternalLink,
  FileCode,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Layers,
  Lock,
  Rocket,
  RotateCcw,
  Server,
  Sparkles,
  Star,
  Table2,
  Tag,
  Trash,
  UserRound,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  type BranchInfo,
  type BranchPayload,
  getBranch,
  getReleases,
  type Migration,
  type Provenance,
  type Release,
  type SchemaDiff,
  type TableInfo,
} from "../api";
import {
  Badge,
  Card,
  cx,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Mono,
  PageHeader,
  SectionTitle,
  Skeleton,
  SourcePill,
  Tooltip,
} from "../components/ui";
import { expiresLabel, formatDateTime, formatNumber, relativeTime } from "../lib/format";
import { useAsync } from "../lib/useAsync";

function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => {
      window.clearInterval(t);
    };
  }, [intervalMs]);
  return now;
}

const LOOKUP: Record<BranchInfo["lookup"], { label: string; tone: "teal" | "warning" | "neutral"; tip: string }> = {
  api: { label: "Live from the Lakebase API", tone: "teal", tip: "Read from the Lakebase control plane just now." },
  stamp: {
    label: "From the deploy stamp",
    tone: "warning",
    tip: "The control-plane lookup didn't work, so these fields come from the provenance stamp the pipeline wrote at deploy time.",
  },
  unavailable: { label: "Lookup unavailable", tone: "neutral", tip: "Neither the Lakebase API nor a deploy stamp was available." },
};

/* ----------------------------------------------------------------------------- (a) hero */

function ForkGraphic({ parent, child }: { parent: string | null; child: string }) {
  const teal = "hsl(var(--db-teal))";
  const muted = "hsl(var(--muted-foreground))";
  return (
    <svg viewBox="0 0 360 96" className="h-auto w-full max-w-[360px]" role="img" aria-label={parent ? `${child} forked from ${parent}` : `${child} is the root branch`}>
      <motion.path
        d="M 12 26 H 340"
        stroke={muted}
        strokeOpacity={0.45}
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
      />
      <text x={12} y={14} fontSize={11} fill={muted} fontFamily="var(--font-mono)">
        {parent ?? child}
      </text>
      <circle cx={12} cy={26} r={5} fill={muted} />
      {parent && (
        <>
          <motion.path
            d="M 120 26 C 160 26, 160 72, 200 72 H 340"
            stroke={teal}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.9, ease: "easeOut", delay: 0.35 }}
          />
          <path
            d="M 120 26 C 160 26, 160 72, 200 72 H 340"
            stroke={teal}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
            strokeDasharray="8 220"
            style={{ animation: "dash-flow 6s linear infinite" }}
          />
          <circle cx={120} cy={26} r={6} fill={teal} />
          <text x={212} y={58} fontSize={10} fill={muted}>
            fork · copy-on-write
          </text>
          <circle cx={340} cy={72} r={6} fill={teal}>
            <animate attributeName="r" values="6;8;6" dur="2s" repeatCount="indefinite" />
          </circle>
          <text x={206} y={90} fontSize={11} fill={teal} fontWeight={700} fontFamily="var(--font-mono)">
            {child}
          </text>
        </>
      )}
    </svg>
  );
}

function Fact({ label, children, icon }: { label: string; children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-ui-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1 min-w-0 break-words text-ui-base">{children}</div>
    </div>
  );
}

function BranchHero({ data, now }: { data: BranchPayload; now: number }) {
  const b = data.branch;
  const server = data.server;
  const lookup = LOOKUP[b.lookup] ?? LOOKUP.unavailable;
  const expiresMs = b.expire_time ? Date.parse(b.expire_time) - now : null;
  const expiryTone = expiresMs === null ? "neutral" : expiresMs <= 0 ? "destructive" : expiresMs < 3_600_000 ? "warning" : "info";
  return (
    <Card className="hero-glow relative overflow-hidden p-5 lg:col-span-2" data-testid="branch-hero">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-ui-sm font-semibold text-muted-foreground">This app is running on branch</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <GitBranch size={26} className="text-teal" aria-hidden />
            <span className="break-all font-mono text-[2rem] font-semibold leading-tight text-teal" data-testid="branch-id">
              {b.branch_id}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={b.state === "READY" ? "success" : "warning"}>{b.state || "UNKNOWN"}</Badge>
            {b.is_protected && (
              <Badge tone="info">
                <Lock size={11} aria-hidden /> protected
              </Badge>
            )}
            {b.is_default && (
              <Badge tone="primary">
                <Star size={11} aria-hidden /> default
              </Badge>
            )}
            {!b.is_protected && !b.is_default && <Badge>ephemeral</Badge>}
            <Tooltip text={lookup.tip}>
              <span tabIndex={0} data-testid="lookup-source">
                <Badge tone={lookup.tone}>
                  <Database size={11} aria-hidden /> {lookup.label}
                </Badge>
              </span>
            </Tooltip>
          </div>
        </div>
        <ForkGraphic parent={b.parent} child={b.branch_id} />
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Fact label="Parent" icon={<GitBranch size={11} aria-hidden />}>
          {b.parent ? <Mono>{b.parent}</Mono> : <span className="text-muted-foreground">none — root branch</span>}
        </Fact>
        <Fact label="Forked at" icon={<Clock size={11} aria-hidden />}>
          {b.forked_at ? (
            <span title={formatDateTime(b.forked_at)}>
              {formatDateTime(b.forked_at)}
              <span className="block text-ui-xs text-muted-foreground">{relativeTime(b.forked_at, now)}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </Fact>
        <Fact label="Created" icon={<Sparkles size={11} aria-hidden />}>
          {b.create_time ? (
            <span>
              {formatDateTime(b.create_time)}
              <span className="block text-ui-xs text-muted-foreground">{relativeTime(b.create_time, now)}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </Fact>
        <Fact label="Expires" icon={<Trash size={11} aria-hidden />}>
          {b.expire_time ? (
            <span>
              <Badge tone={expiryTone} className="text-ui-sm">
                <span data-testid="expires-label">{expiresLabel(b.expire_time, now)}</span>
              </Badge>
              <span className="mt-0.5 block text-ui-xs text-muted-foreground">{formatDateTime(b.expire_time)}</span>
            </span>
          ) : (
            <span className="text-muted-foreground" data-testid="expires-label">
              no expiry
            </span>
          )}
        </Fact>
      </div>
      {server && (
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-ui-sm" data-testid="server-info">
          <span className="flex items-center gap-1.5 font-semibold">
            <Server size={13} className="text-teal" aria-hidden /> {server.version}
          </span>
          <span className="text-muted-foreground">
            database <Mono className="text-foreground">{server.database}</Mono>
          </span>
          <span className="min-w-0 truncate text-muted-foreground" title={server.current_user}>
            connected as <Mono className="text-foreground">{server.current_user}</Mono>
          </span>
        </div>
      )}
      <div className="mt-3 truncate font-mono text-ui-xs text-muted-foreground" title={b.name}>
        {b.name}
      </div>
    </Card>
  );
}

/* ----------------------------------------------------------------------------- (b) provenance */

function ProvenanceCard({ p }: { p: Provenance | null }) {
  return (
    <Card className="p-5" data-testid="provenance">
      <SectionTitle title="Provenance" hint="Stamped by the pipeline that deployed this app." />
      {!p ? (
        <EmptyState
          icon={<Rocket size={20} aria-hidden />}
          title="No provenance stamp"
          hint="This deployment wasn't made by the CI/CD pipeline (for example a local run)."
        />
      ) : (
        <dl className="grid gap-3 text-ui-base">
          <Row icon={<GitCommitHorizontal size={13} aria-hidden />} label="Git commit">
            <Mono>{p.git_sha ?? "—"}</Mono>
          </Row>
          <Row icon={<GitBranch size={13} aria-hidden />} label="Git ref">
            <Mono>{p.git_ref ?? "—"}</Mono>
          </Row>
          <Row icon={<GitPullRequest size={13} aria-hidden />} label="Pull request">
            {p.pr_number != null ? <span className="font-semibold">#{p.pr_number}</span> : "—"}
          </Row>
          <Row icon={<UserRound size={13} aria-hidden />} label="Deployed by">
            {p.deployed_by ?? "—"}
          </Row>
          <Row icon={<Clock size={13} aria-hidden />} label="Deployed at">
            {p.deployed_at ? (
              <span title={formatDateTime(p.deployed_at)}>
                {formatDateTime(p.deployed_at)} <span className="text-muted-foreground">· {relativeTime(p.deployed_at)}</span>
              </span>
            ) : (
              "—"
            )}
          </Row>
          <Row icon={<ExternalLink size={13} aria-hidden />} label="Preview URL">
            {p.preview_url ? (
              <a href={p.preview_url} target="_blank" rel="noreferrer noopener" className="break-all font-semibold text-primary hover:underline">
                {p.preview_url.replace(/^https?:\/\//, "")}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              "—"
            )}
          </Row>
        </dl>
      )}
    </Card>
  );
}

function Row({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-baseline gap-2">
      <dt className="flex items-center gap-1.5 text-ui-sm text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </div>
  );
}

/* ----------------------------------------------------------------------------- (c) migrations */

function MigrationTimeline({ version, migrations }: { version: string | null; migrations: Migration[] }) {
  const fresh = migrations.filter((m) => m.on_this_branch).length;
  return (
    <Card className="p-5" data-testid="migrations">
      <SectionTitle
        title="Schema version"
        hint={fresh ? `${fresh} migration${fresh === 1 ? "" : "s"} applied only on this branch` : "Same migrations as the parent branch"}
        right={
          version && (
            <span className="rounded-lg border border-teal/40 bg-teal/10 px-2.5 py-1 font-mono text-ui-lg font-semibold text-teal" data-testid="schema-version">
              {version}
            </span>
          )
        }
      />
      {migrations.length === 0 ? (
        <EmptyState icon={<FileCode size={20} aria-hidden />} title="No migrations recorded" hint="The schema history table is empty on this branch." />
      ) : (
        <ol className="relative ml-2 border-l border-border pl-5">
          {migrations.map((m, i) => (
            <motion.li
              key={m.version}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.35, ease: "easeOut", delay: i * 0.06 }}
              className="relative pb-4 last:pb-0"
              data-testid="migration"
              data-new={m.on_this_branch ? "true" : "false"}
            >
              <span
                className={cx(
                  "absolute -left-[27px] top-1 grid h-3.5 w-3.5 place-items-center rounded-full border-2",
                  m.on_this_branch ? "border-teal bg-teal" : "border-muted-foreground/60 bg-card",
                )}
                style={m.on_this_branch ? { animation: "pulse-ring 2.2s ease-out infinite", ["--pulse-color" as string]: "hsl(var(--db-teal) / 0.5)" } : undefined}
                aria-hidden
              />
              <div className="flex flex-wrap items-center gap-2">
                <Mono className={cx("font-semibold", m.on_this_branch && "text-teal")}>{m.version}</Mono>
                <span className="font-semibold">{m.description}</span>
                {m.on_this_branch && (
                  <Badge tone="teal">
                    <Sparkles size={11} aria-hidden /> new on this branch
                  </Badge>
                )}
              </div>
              <div className="mt-0.5 text-ui-xs text-muted-foreground">
                {m.applied_at ? <span title={formatDateTime(m.applied_at)}>applied {relativeTime(m.applied_at)}</span> : "not applied"}
                {m.applied_by && <> · by {m.applied_by}</>}
                {m.execution_ms != null && <> · {formatNumber(m.execution_ms)} ms</>}
              </div>
            </motion.li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------------------- (d) schema diff */

function DiffChips({ title, items, icon, tone }: { title: string; items: string[]; icon: ReactNode; tone: "teal" | "destructive" }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="mb-1.5 text-ui-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {title} <span className="font-mono">({items.length})</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((x) => (
          <Badge key={x} tone={tone} className="font-mono text-ui-sm">
            {icon}
            {x}
          </Badge>
        ))}
      </div>
    </div>
  );
}

function SchemaDiffCard({ diff: raw, parent }: { diff: SchemaDiff; parent: string | null }) {
  const diff: SchemaDiff = {
    added_columns: raw.added_columns ?? [],
    added_tables: raw.added_tables ?? [],
    added_indexes: raw.added_indexes ?? [],
    removed: raw.removed ?? [],
  };
  const empty = !diff.added_columns.length && !diff.added_tables.length && !diff.added_indexes.length && !diff.removed.length;
  return (
    <Card className="p-5" data-testid="schema-diff">
      <SectionTitle title="What this branch changed" hint={`Schema diff vs ${parent ?? "the parent"} at deploy time — what a reviewer is approving.`} />
      {empty ? (
        <p className="text-ui-sm text-muted-foreground">No schema changes compared with the parent branch.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <DiffChips title="Added columns" items={diff.added_columns} icon={<Columns3 size={11} aria-hidden />} tone="teal" />
          <DiffChips title="Added tables / views" items={diff.added_tables} icon={<Table2 size={11} aria-hidden />} tone="teal" />
          <DiffChips title="Added indexes" items={diff.added_indexes} icon={<Layers size={11} aria-hidden />} tone="teal" />
          <DiffChips title="Removed" items={diff.removed} icon={<Trash size={11} aria-hidden />} tone="destructive" />
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------------------- (e) tables */

function TableRow({ t, isNew, defaultOpen }: { t: TableInfo; isNew: boolean; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const added = t.columns.filter((c) => c.added_on_this_branch).length;
  const panelId = `tbl-${t.name}`;
  return (
    <div className="border-t border-border first:border-t-0" data-testid="table-item">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-muted/30"
      >
        <motion.span animate={{ rotate: open ? 0 : -90 }} transition={{ type: "spring", stiffness: 500, damping: 30 }} className="text-muted-foreground">
          <ChevronDown size={16} aria-hidden />
        </motion.span>
        <Table2 size={15} className={isNew || added ? "text-teal" : "text-muted-foreground"} aria-hidden />
        <Mono className="font-semibold">{t.name}</Mono>
        <Badge>{t.kind}</Badge>
        {isNew && <Badge tone="teal">new on this branch</Badge>}
        {!isNew && added > 0 && (
          <Badge tone="teal">
            +{added} column{added === 1 ? "" : "s"}
          </Badge>
        )}
        <span className="ml-auto flex items-center gap-4 text-ui-sm text-muted-foreground">
          <span>
            <span className="font-mono text-foreground">{formatNumber(t.rows)}</span> rows
          </span>
          <span className="w-16 text-right font-mono">{t.size ?? "—"}</span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={panelId}
            key="cols"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
            className="overflow-hidden"
          >
            <div className="overflow-x-auto px-4 pb-4">
              <table className="w-full min-w-[420px] text-left text-ui-sm" aria-label={`Columns of ${t.name}`}>
                <thead className="text-ui-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-1.5 font-semibold">Column</th>
                    <th scope="col" className="px-3 py-1.5 font-semibold">Type</th>
                    <th scope="col" className="px-3 py-1.5 font-semibold">Nullable</th>
                    <th scope="col" className="px-3 py-1.5 font-semibold">
                      <span className="sr-only">Change</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {t.columns.map((c) => (
                    <tr
                      key={c.name}
                      data-testid="column-row"
                      data-added={c.added_on_this_branch ? "true" : "false"}
                      className={cx("border-t border-border/60", c.added_on_this_branch && "bg-teal/10")}
                      style={c.added_on_this_branch ? { boxShadow: "inset 3px 0 0 hsl(var(--db-teal))" } : undefined}
                    >
                      <td className={cx("px-3 py-1.5 font-mono", c.added_on_this_branch && "font-semibold text-teal")}>{c.name}</td>
                      <td className="px-3 py-1.5 font-mono text-muted-foreground">{c.type}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{c.nullable ? "yes" : "no"}</td>
                      <td className="px-3 py-1.5 text-right">
                        {c.added_on_this_branch && <Badge tone="teal">added on this branch</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function TablesCard({ tables, diff }: { tables: TableInfo[]; diff: SchemaDiff | null }) {
  const addedTables = new Set(diff?.added_tables ?? []);
  return (
    <Card className="overflow-hidden" data-testid="tables">
      <div className="px-5 pt-5">
        <SectionTitle title="Tables" hint="Highlighted columns exist only on this branch — exactly what the PR changed in the database." />
      </div>
      {tables.length === 0 ? (
        <div className="px-5 pb-5">
          <EmptyState icon={<Table2 size={20} aria-hidden />} title="No tables found" hint="The app schema is empty on this branch." />
        </div>
      ) : (
        <div className="border-t border-border">
          {tables.map((t) => {
            const isNew = addedTables.has(t.name) || (t.columns.length > 0 && t.columns.every((c) => c.added_on_this_branch));
            const changed = isNew || t.columns.some((c) => c.added_on_this_branch);
            return <TableRow key={t.name} t={t} isNew={isNew} defaultOpen={changed} />;
          })}
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------------------- (f) releases */

function ReleaseItem({ r, index }: { r: Release; index: number }) {
  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut", delay: index * 0.05 }}
      className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-border px-5 py-3 first:border-t-0"
      data-testid="release"
    >
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-success/12 text-success">
        <Tag size={16} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold">Release #{r.id}</span>
          <Mono className="text-muted-foreground">{r.git_sha}</Mono>
          <Badge tone="teal">
            <Database size={11} aria-hidden /> {r.schema_version}
          </Badge>
          {r.migrations.map((m) => (
            <Badge key={m} className="font-mono">
              {m}
            </Badge>
          ))}
        </div>
        {r.notes && <div className="mt-0.5 text-ui-base">{r.notes}</div>}
        <div className="mt-0.5 text-ui-xs text-muted-foreground">
          <span title={formatDateTime(r.released_at)}>released {relativeTime(r.released_at)}</span> · by {r.released_by}
        </div>
      </div>
      {r.rollback_branch && (
        <Tooltip text="The branch snapshot taken just before this release — restore from it to roll back.">
          <span tabIndex={0}>
            <Badge tone="info" className="font-mono">
              <RotateCcw size={11} aria-hidden /> {r.rollback_branch}
            </Badge>
          </span>
        </Tooltip>
      )}
    </motion.li>
  );
}

function Releases() {
  const releases = useAsync(getReleases, []);
  const items = [...(releases.data?.items ?? [])].sort((a, b) => (b.released_at ?? "").localeCompare(a.released_at ?? "") || b.id - a.id);
  return (
    <Card className="overflow-hidden" data-testid="releases">
      <div className="px-5 pt-5">
        <SectionTitle
          title="Releases"
          hint="Every merge to main is a release — newest first."
          right={releases.data && <SourcePill source={releases.data.source} reason={releases.data.source_reason} compact label="Releases source" />}
        />
      </div>
      <div className="pb-2">
        {releases.error && !releases.data ? (
          <div className="px-5 pb-4">
            <ErrorBanner error={releases.error} title="Couldn't load releases" onRetry={releases.reload} />
          </div>
        ) : !releases.data ? (
          <div className="px-5 pb-4">
            <LoadingBlock rows={3} label="Loading releases" />
          </div>
        ) : items.length === 0 ? (
          <div className="px-5 pb-4">
            <EmptyState icon={<Tag size={20} aria-hidden />} title="No releases yet" hint="The first merge to main that reaches production shows up here." />
          </div>
        ) : (
          <ol className="border-t border-border">
            {items.map((r, i) => (
              <ReleaseItem key={r.id} r={r} index={i} />
            ))}
          </ol>
        )}
      </div>
    </Card>
  );
}

/* ----------------------------------------------------------------------------- page */

export default function DataBranch() {
  const branch = useAsync(getBranch, []);
  const now = useNow();
  const data = branch.data;

  return (
    <div>
      <PageHeader
        title="Data Branch"
        icon={<GitBranch size={20} aria-hidden />}
        subtitle="Which database is this app running on, how did it get here, and what did this branch change in the schema?"
        source={data?.source}
        sourceReason={data?.source_reason}
      />

      {branch.error && !data ? (
        <ErrorBanner error={branch.error} title="Couldn't read the branch this app is bound to" onRetry={branch.reload} />
      ) : !data ? (
        <div className="grid gap-4 lg:grid-cols-3" data-testid="loading">
          <Skeleton className="h-[260px] rounded-xl lg:col-span-2" />
          <Skeleton className="h-[260px] rounded-xl" />
          <Skeleton className="h-[220px] rounded-xl" />
          <Skeleton className="h-[220px] rounded-xl lg:col-span-2" />
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <BranchHero data={data} now={now} />
          <ProvenanceCard p={data.provenance} />
          <MigrationTimeline version={data.schema_version} migrations={data.migrations ?? []} />
          <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
            {data.schema_diff && <SchemaDiffCard diff={data.schema_diff} parent={data.branch.parent} />}
            <TablesCard tables={data.tables ?? []} diff={data.schema_diff} />
          </div>
        </div>
      )}

      <div className="mt-4">
        <Releases />
      </div>
    </div>
  );
}
