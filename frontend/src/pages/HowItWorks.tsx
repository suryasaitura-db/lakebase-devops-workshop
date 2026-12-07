import { motion } from "framer-motion";
import {
  AppWindow,
  Database,
  ExternalLink,
  FileCode,
  FlaskConical,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Link2,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Trash,
  Workflow,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { type Environment, getLinks, type LinkItem, type Meta } from "../api";
import { BranchChip, EnvironmentPill } from "../components/EnvironmentPill";
import FlowDiagram, { type FlowEdge, type FlowLane, type FlowNode } from "../components/FlowDiagram";
import { Card, EmptyState, enter, LoadingBlock, PageHeader, SectionTitle } from "../components/ui";
import { useMeta } from "../lib/meta";
import { useAsync } from "../lib/useAsync";

const TEAL = "hsl(var(--db-teal))";
const LANE_COLOR = {
  A: "hsl(var(--info))", // local / inner loop
  B: "hsl(var(--warning))", // preview / outer loop
  C: "hsl(var(--success))", // production / release
};
const IC = { size: 15, "aria-hidden": true } as const;

// Geometry: 5 columns, 3 lanes.
const W = 1130;
const NW = 200;
const NH = 88;
const COL = [0, 232, 464, 696, 928];
const LANE_TOP = [0, 192, 384];
const LANE_H = 148;
const NODE_PAD = 46; // node top offset inside its lane band
const H = LANE_TOP[2] + LANE_H + 4;

/** Which node is "you are here" for each environment. */
export const YOU_ARE_HERE: Record<Environment, { node: string; lane: "A" | "B" | "C" }> = {
  local: { node: "a-branch", lane: "A" },
  preview: { node: "b-preview", lane: "B" },
  production: { node: "c-cleanup", lane: "C" },
};

export function buildFlow(meta: Meta | undefined): { nodes: FlowNode[]; edges: FlowEdge[]; lanes: FlowLane[] } {
  const env: Environment = meta?.environment ?? "local";
  const here = YOU_ARE_HERE[env] ?? YOU_ARE_HERE.local;
  const pr = env === "preview" && meta?.preview_id?.startsWith("pr-") ? meta.preview_id : "pr-N";
  const feat = env === "local" && meta?.lakebase?.branch ? meta.lakebase.branch : "feat-x";
  const previewBranch = env === "preview" && meta?.lakebase?.branch ? meta.lakebase.branch : pr;

  const y = (lane: number) => LANE_TOP[lane] + NODE_PAD;
  const node = (n: Omit<FlowNode, "w" | "h">): FlowNode => ({
    ...n,
    w: NW,
    h: NH,
    highlight: n.id === here.node,
    tag: n.id === here.node ? "You are here" : undefined,
  });

  const nodes: FlowNode[] = [
    // Lane A — inner loop
    node({ id: "a-git", x: COL[0], y: y(0), step: 1, title: "Feature branch", subtitle: "git checkout -b feature/x", icon: <GitBranch {...IC} />, accent: LANE_COLOR.A }),
    node({ id: "a-branch", x: COL[1], y: y(0), step: 2, title: "Paired DB branch", subtitle: `${feat}: copy-on-write clone, ~1 s`, icon: <Database {...IC} />, accent: TEAL }),
    node({ id: "a-tdd", x: COL[2], y: y(0), step: 3, title: "Test-first on real data", subtitle: "red → green → refactor", icon: <FlaskConical {...IC} />, accent: LANE_COLOR.A }),
    node({ id: "a-mig", x: COL[3], y: y(0), step: 4, title: "Migration V00n", subtitle: `applied on branch ${feat}`, icon: <FileCode {...IC} />, accent: TEAL }),
    // Lane B — outer loop
    node({ id: "b-pr", x: COL[0], y: y(1), step: 5, title: "Open PR", subtitle: "feature/x → main", icon: <GitPullRequest {...IC} />, accent: LANE_COLOR.B }),
    node({ id: "b-ci", x: COL[1], y: y(1), step: 6, title: `CI branch ${pr}`, subtitle: "forked from production", icon: <Database {...IC} />, accent: TEAL }),
    node({ id: "b-test", x: COL[2], y: y(1), step: 7, title: "Migrate + tests", subtitle: "+ schema diff vs parent", icon: <ShieldCheck {...IC} />, accent: LANE_COLOR.B }),
    node({ id: "b-deploy", x: COL[3], y: y(1), step: 8, title: "Deploy preview", subtitle: "bundle deploy -t preview", icon: <Rocket {...IC} />, accent: LANE_COLOR.B }),
    node({ id: "b-preview", x: COL[4], y: y(1), step: 9, title: "Preview app", subtitle: `bound to branch ${previewBranch}`, icon: <AppWindow {...IC} />, accent: LANE_COLOR.B }),
    // Lane C — release
    node({ id: "c-merge", x: COL[0], y: y(2), step: 10, title: "Merge", subtitle: "PR approved → main", icon: <GitMerge {...IC} />, accent: LANE_COLOR.C }),
    node({ id: "c-rollback", x: COL[1], y: y(2), step: 11, title: "Rollback-point branch", subtitle: "snapshot of production", icon: <RotateCcw {...IC} />, accent: TEAL }),
    node({ id: "c-replay", x: COL[2], y: y(2), step: 12, title: "Replay migration", subtitle: "same V00n on production", icon: <Database {...IC} />, accent: TEAL }),
    node({ id: "c-deploy", x: COL[3], y: y(2), step: 13, title: "Deploy production", subtitle: "bundle deploy -t prod", icon: <Rocket {...IC} />, accent: LANE_COLOR.C }),
    node({ id: "c-cleanup", x: COL[4], y: y(2), step: 14, title: "Clean up", subtitle: `delete ${pr} + feat-x`, icon: <Trash {...IC} />, accent: LANE_COLOR.C }),
  ];

  const A = LANE_COLOR.A;
  const B = LANE_COLOR.B;
  const C = LANE_COLOR.C;
  const edges: FlowEdge[] = [
    { from: "a-git", to: "a-branch", color: TEAL, dots: 2 },
    { from: "a-branch", to: "a-tdd", color: A, dots: 2 },
    { from: "a-tdd", to: "a-mig", color: A, dots: 2 },
    { from: "a-mig", to: "b-pr", fromSide: "bottom", toSide: "top", color: B, dots: 3, label: "git push · open PR" },
    { from: "b-pr", to: "b-ci", color: TEAL, dots: 2 },
    { from: "b-ci", to: "b-test", color: B, dots: 2 },
    { from: "b-test", to: "b-deploy", color: B, dots: 2 },
    { from: "b-deploy", to: "b-preview", color: B, dots: 2 },
    { from: "b-preview", to: "c-merge", fromSide: "bottom", toSide: "top", color: C, dots: 3, label: "review · approve · merge" },
    { from: "c-merge", to: "c-rollback", color: TEAL, dots: 2 },
    { from: "c-rollback", to: "c-replay", color: C, dots: 2 },
    { from: "c-replay", to: "c-deploy", color: C, dots: 2 },
    { from: "c-deploy", to: "c-cleanup", color: C, dots: 2, dashed: true },
  ];

  const lanes: FlowLane[] = [
    { id: "A", y: LANE_TOP[0], h: LANE_H, title: "A · Inner loop", subtitle: "developer or agent", color: A, active: here.lane === "A" },
    { id: "B", y: LANE_TOP[1], h: LANE_H, title: "B · Outer loop", subtitle: "pull request", color: B, active: here.lane === "B" },
    { id: "C", y: LANE_TOP[2], h: LANE_H, title: "C · Release", subtitle: "merge to main", color: C, active: here.lane === "C" },
  ];

  return { nodes, edges, lanes };
}

/** Scales a fixed-size diagram to the available width (0.7×–1.3×); scrolls horizontally below that. */
function ScaleToFit({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? width;
      if (w > 0) setScale(Math.max(0.7, Math.min(1.3, w / width)));
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, [width]);
  return (
    <div ref={ref} className="w-full overflow-x-auto overflow-y-hidden">
      <div style={{ width: width * scale, height: height * scale, margin: "0 auto" }}>
        <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: "top left" }}>{children}</div>
      </div>
    </div>
  );
}

const STEPS: { n: string; title: string; body: ReactNode; color: string; icon: ReactNode }[] = [
  {
    n: "1–4",
    title: "Inner loop",
    color: LANE_COLOR.A,
    icon: <GitBranch size={16} aria-hidden />,
    body: (
      <>
        Every git branch gets a <strong>paired Lakebase branch</strong> — a copy-on-write clone of production
        created in about a second. Write the failing test first, then the migration, against real data, without
        touching production.
      </>
    ),
  },
  {
    n: "5–9",
    title: "Outer loop",
    color: LANE_COLOR.B,
    icon: <GitPullRequest size={16} aria-hidden />,
    body: (
      <>
        Opening a PR forks a fresh <strong>CI branch pr-N</strong> from production, replays the migrations, runs
        the tests and publishes a schema diff. A preview app bound to pr-N lets reviewers click through the
        change on its own database.
      </>
    ),
  },
  {
    n: "10–14",
    title: "Release",
    color: LANE_COLOR.C,
    icon: <GitMerge size={16} aria-hidden />,
    body: (
      <>
        Merging to main first takes a <strong>rollback-point branch</strong>, then replays the same migration on
        production and deploys the prod bundle. The temporary pr-N and feat-x branches are deleted.
      </>
    ),
  },
  {
    n: "1–14",
    title: "The database follows the code",
    color: TEAL,
    icon: <Workflow size={16} aria-hidden />,
    body: (
      <>
        Branch, test, review, release, roll back — the database does each step in lock-step with git. The pill in
        the top bar always shows which environment and <strong>which database branch</strong> you're on.
      </>
    ),
  },
];

function YouAreHere({ meta }: { meta: Meta }) {
  const where =
    meta.environment === "production"
      ? "the production app"
      : meta.environment === "preview"
        ? `the preview app for ${meta.preview_id ?? "a pull request"}`
        : "a local development copy";
  return (
    <motion.div
      {...enter}
      className="hero-glow mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-4 py-3"
      data-testid="you-are-here"
    >
      <span className="text-ui-md">
        You're looking at <strong>{where}</strong>, bound to database branch
      </span>
      <BranchChip branch={meta.lakebase?.branch ?? "unknown"} />
      <EnvironmentPill meta={meta} className="ml-auto" />
    </motion.div>
  );
}

function groupLinks(items: LinkItem[]): [string, LinkItem[]][] {
  const groups = new Map<string, LinkItem[]>();
  for (const it of items) {
    const g = it.group || "Other";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(it);
  }
  return [...groups.entries()];
}

function WhereItRuns() {
  const { data, loading, error } = useAsync(getLinks, []);
  const items = data?.items ?? [];
  return (
    <section aria-label="Where it runs" className="mt-8">
      <SectionTitle title="Where it runs" hint="Jump from the explanation to the real resources behind this deployment." />
      {loading && !data ? (
        <LoadingBlock rows={2} label="Loading deep links" />
      ) : error || items.length === 0 ? (
        <EmptyState
          icon={<Link2 size={20} aria-hidden />}
          title="No deep links for this deployment"
          hint="The backend didn't return any resource links. The app itself works normally."
        />
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="links-panel">
            {groupLinks(items).map(([group, links], gi) => (
              <Card key={group} className="p-4" transition={{ duration: 0.4, ease: "easeOut", delay: gi * 0.06 }}>
                <div className="mb-2 text-ui-xs font-extrabold uppercase tracking-wider text-muted-foreground">{group}</div>
                <ul className="space-y-1.5">
                  {links.map((l) => (
                    <li key={l.url + l.label}>
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="group inline-flex items-start gap-2 rounded text-ui-base font-semibold text-foreground hover:text-primary"
                      >
                        <ExternalLink size={14} className="mt-0.5 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden />
                        <span>{l.label}</span>
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
          {data?.note && <p className="mt-2 text-ui-sm text-muted-foreground">{data.note}</p>}
        </>
      )}
    </section>
  );
}

export default function HowItWorks() {
  const { meta } = useMeta();
  const { nodes, edges, lanes } = buildFlow(meta);

  return (
    <div>
      <PageHeader
        title="How It Works"
        icon={<Workflow size={20} aria-hidden />}
        subtitle="How a change travels from a laptop to production — and how the Lakebase database branches with it at every step."
        source={meta?.source}
        sourceReason={meta?.source_reason}
      />

      {meta && <YouAreHere meta={meta} />}

      <Card className="hero-glow p-4 md:p-5">
        <ScaleToFit width={W} height={H}>
          <FlowDiagram nodes={nodes} edges={edges} lanes={lanes} width={W} height={H} />
        </ScaleToFit>
      </Card>

      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4" data-testid="steps-legend">
        {STEPS.map((s, i) => (
          <Card key={s.title} className="p-4" transition={{ duration: 0.4, ease: "easeOut", delay: 0.1 + i * 0.06 }}>
            <div className="flex items-center gap-2">
              <span
                className="grid h-7 w-7 place-items-center rounded-lg"
                style={{ color: s.color, background: `color-mix(in srgb, ${s.color} 16%, transparent)` }}
              >
                {s.icon}
              </span>
              <span className="font-mono text-ui-xs font-semibold" style={{ color: s.color }}>
                STEPS {s.n}
              </span>
            </div>
            <div className="mt-2 text-ui-md font-bold">{s.title}</div>
            <p className="mt-1 text-ui-sm leading-relaxed text-muted-foreground">{s.body}</p>
          </Card>
        ))}
      </div>

      <WhereItRuns />
    </div>
  );
}
