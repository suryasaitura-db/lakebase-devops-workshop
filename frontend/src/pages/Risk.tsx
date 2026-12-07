import { motion } from "framer-motion";
import { AlarmClock, Ban, CalendarClock, ShieldAlert, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { getRisk, type OwnerRisk, type Priority, type RiskReport } from "../api";
import { Badge, Card, EmptyState, ErrorBanner, hoverSpring, LoadingBlock, PageHeader, SectionTitle } from "../components/ui";
import { formatDate, formatNumber } from "../lib/format";
import { useAsync } from "../lib/useAsync";

// Risk board: who is carrying late or stuck work. Needs schema V003+ (due_date, priority,
// v_owner_risk); nav.tsx gates the tab on meta.capabilities.risk_board.

const PRIORITY_TONE: Record<Priority, "destructive" | "warning" | "info" | "neutral"> = {
  critical: "destructive",
  high: "warning",
  medium: "info",
  low: "neutral",
};

function Kpi({ label, value, icon, tone, i }: { label: string; value: number | undefined; icon: ReactNode; tone: string; i: number }) {
  return (
    <motion.div
      data-testid="risk-kpi"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut", delay: i * 0.05 }}
      whileHover={{ y: -3, transition: hoverSpring }}
      className="rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex items-center justify-between text-ui-sm text-muted-foreground">
        <span>{label}</span>
        <span style={{ color: tone }}>{icon}</span>
      </div>
      <div className="mt-3 text-[2.1rem] font-extrabold leading-none tabular-nums">{formatNumber(value ?? 0)}</div>
    </motion.div>
  );
}

function scoreColor(o: OwnerRisk, max: number): string {
  const t = max ? o.risk_score / max : 0;
  return t > 0.66 ? "hsl(var(--destructive))" : t > 0.33 ? "hsl(var(--warning))" : "hsl(var(--db-teal))";
}

function RiskTooltip({ active, payload }: { active?: boolean; payload?: { payload?: OwnerRisk }[] }) {
  const o = active ? payload?.[0]?.payload : undefined;
  if (!o) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-ui-sm shadow-xl">
      <div className="mb-1 font-semibold">{o.owner}</div>
      <div className="text-muted-foreground">risk score <span className="float-right pl-4 font-mono text-foreground">{o.risk_score}</span></div>
      <div className="text-muted-foreground">overdue <span className="float-right pl-4 font-mono text-foreground">{o.overdue}</span></div>
      <div className="text-muted-foreground">blocked <span className="float-right pl-4 font-mono text-foreground">{o.blocked}</span></div>
      <div className="text-muted-foreground">due in 7 days <span className="float-right pl-4 font-mono text-foreground">{o.due_7d}</span></div>
    </div>
  );
}

function OwnerChart({ owners }: { owners: OwnerRisk[] }) {
  const max = Math.max(0, ...owners.map((o) => o.risk_score));
  const height = Math.max(160, owners.length * 34 + 24);
  return (
    <Card className="p-4">
      <SectionTitle title="Risk score by owner" hint="Overdue items weighted by priority (critical 8 · high 4 · medium 2 · low 1), plus 3 per blocked item." />
      <div style={{ height }} role="img" aria-label={`Bar chart of risk score for ${owners.length} owners`}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height }}>
          <BarChart data={owners} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }} barCategoryGap={8}>
            <CartesianGrid horizontal={false} stroke="hsl(var(--border))" strokeDasharray="2 4" />
            <XAxis type="number" allowDecimals={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="owner" width={112} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} axisLine={false} tickLine={false} />
            <ChartTooltip cursor={{ fill: "hsl(var(--muted) / 0.5)" }} content={<RiskTooltip />} />
            <Bar dataKey="risk_score" name="Risk score" radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive animationDuration={700}>
              {owners.map((o) => <Cell key={o.owner} fill={scoreColor(o, max)} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

function OverdueTable({ data }: { data: RiskReport }) {
  if (data.overdue.length === 0) return <EmptyState title="Nothing is overdue" hint="Every open action is inside its due date." />;
  return (
    <Card className="overflow-hidden p-0">
      <div className="p-4 pb-2">
        <SectionTitle title="Most overdue" hint="Open actions past their due date, longest first." />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-ui-sm" data-testid="overdue-table">
          <thead className="border-y border-border bg-muted/40 text-ui-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2">Action</th>
              <th className="px-4 py-2">Owner</th>
              <th className="px-4 py-2">Priority</th>
              <th className="px-4 py-2">Due</th>
              <th className="px-4 py-2 text-right">Days late</th>
            </tr>
          </thead>
          <tbody>
            {data.overdue.map((a) => (
              <tr key={a.id} className="border-b border-border/60 last:border-0">
                <td className="px-4 py-2">
                  <div className="font-medium">{a.title}</div>
                  <Link to={`/actions?meeting_id=${a.meeting_id}`} className="text-ui-xs text-muted-foreground hover:text-primary">
                    {a.meeting_title}
                  </Link>
                </td>
                <td className="px-4 py-2">{a.owner}</td>
                <td className="px-4 py-2"><Badge tone={PRIORITY_TONE[a.priority]}>{a.priority}</Badge></td>
                <td className="px-4 py-2 tabular-nums">{formatDate(a.due_date)}</td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums text-destructive">{a.days_overdue}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function Risk() {
  const risk = useAsync(getRisk, []);
  const d = risk.data;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Risk"
        icon={<ShieldAlert size={20} />}
        subtitle="Who is carrying late or stuck work. Due dates and priorities arrived with schema V003, on this branch first."
        source={d?.source}
        sourceReason={d?.source_reason}
      />
      {risk.error && !d ? (
        <ErrorBanner error={risk.error} onRetry={risk.reload} />
      ) : !d ? (
        <LoadingBlock />
      ) : !d.available ? (
        <EmptyState title="This branch has no risk data yet" hint="The Risk board needs migration V003 (due dates and priorities)." />
      ) : d.owners.length === 0 ? (
        <EmptyState title="No actions yet" hint="Risk appears once actions have owners and due dates." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi i={0} label="Overdue" value={d.totals.overdue} icon={<AlarmClock size={16} />} tone="hsl(var(--destructive))" />
            <Kpi i={1} label="Due in 7 days" value={d.totals.due_7d} icon={<CalendarClock size={16} />} tone="hsl(var(--warning))" />
            <Kpi i={2} label="Blocked" value={d.totals.blocked} icon={<Ban size={16} />} tone="hsl(var(--status-blocked))" />
            <Kpi i={3} label="Owners at risk" value={d.totals.owners_at_risk} icon={<Users size={16} />} tone="hsl(var(--db-teal))" />
          </div>
          <OwnerChart owners={d.owners} />
          <OverdueTable data={d} />
        </>
      )}
    </div>
  );
}
