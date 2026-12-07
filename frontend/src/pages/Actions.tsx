import { AnimatePresence, motion } from "framer-motion";
import { FlaskConical, ListChecks, LoaderCircle, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import {
  ACTION_STATUSES,
  type ActionItem,
  type ActionStatus,
  createAction,
  getActions,
  getMeetings,
  getSummary,
  type Meeting,
  STATUS_LABEL,
  type Summary,
  updateAction,
} from "../api";
import {
  Button,
  Card,
  cx,
  EmptyState,
  ErrorBanner,
  Field,
  hoverSpring,
  inputClass,
  LoadingBlock,
  PageHeader,
  SectionTitle,
  Skeleton,
  SourcePill,
  statusColor,
  StatusBadge,
} from "../components/ui";
import { formatDate, formatDateTime, formatNumber, relativeTime } from "../lib/format";
import { useToast } from "../lib/toast";
import { errorMessage, useAsync } from "../lib/useAsync";

/* ----------------------------------------------------------------------------- KPI tiles */

function KpiTiles({
  summary,
  active,
  onPick,
}: {
  summary: Summary;
  active: ActionStatus | "";
  onPick: (s: ActionStatus | "") => void;
}) {
  const total = summary.counts.total || ACTION_STATUSES.reduce((n, s) => n + summary.counts[s], 0);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="kpi-tiles">
      {ACTION_STATUSES.map((s, i) => {
        const value = summary.counts[s] ?? 0;
        const pct = total ? Math.round((value / total) * 100) : 0;
        const isActive = active === s;
        return (
          <motion.button
            key={s}
            type="button"
            data-testid={`kpi-${s}`}
            aria-pressed={isActive}
            aria-label={`${STATUS_LABEL[s]}: ${value} actions${isActive ? " (filter active)" : ""}`}
            onClick={() => onPick(isActive ? "" : s)}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: "easeOut", delay: i * 0.05 }}
            whileHover={{ y: -3, transition: hoverSpring }}
            whileTap={{ scale: 0.98 }}
            className={cx(
              "relative overflow-hidden rounded-xl border bg-card p-4 text-left shadow-sm",
              isActive ? "border-transparent ring-2" : "border-border",
            )}
            style={isActive ? { ["--tw-ring-color" as string]: statusColor(s) } : undefined}
          >
            <div className="flex items-center justify-between">
              <StatusBadge status={s} />
              <span className="text-ui-xs text-muted-foreground">{pct}%</span>
            </div>
            <div className="mt-3 text-[2.1rem] font-extrabold leading-none tabular-nums">{formatNumber(value)}</div>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <motion.div
                className="h-full rounded-full"
                style={{ background: statusColor(s) }}
                initial={{ width: 0 }}
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.7, ease: "easeOut", delay: 0.15 + i * 0.05 }}
              />
            </div>
          </motion.button>
        );
      })}
    </div>
  );
}

/* ----------------------------------------------------------------------------- owner chart */

interface ChartTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: { dataKey?: string | number; value?: number }[];
}

function OwnerTooltip({ active, label, payload }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((n, p) => n + (Number(p.value) || 0), 0);
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-ui-sm shadow-xl">
      <div className="mb-1 font-semibold">{label}</div>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: statusColor(p.dataKey as ActionStatus) }} />
          <span className="text-muted-foreground">{STATUS_LABEL[p.dataKey as ActionStatus]}</span>
          <span className="ml-auto pl-4 font-mono tabular-nums">{p.value}</span>
        </div>
      ))}
      <div className="mt-1 border-t border-border pt-1 text-muted-foreground">
        Total <span className="float-right font-mono text-foreground">{total}</span>
      </div>
    </div>
  );
}

function OwnerChart({ summary }: { summary: Summary }) {
  const data = summary.by_owner;
  const height = Math.max(180, data.length * 38 + 36);
  return (
    <Card className="p-4" data-testid="owner-chart">
      <SectionTitle
        title="Actions by owner"
        hint="Stacked by status — hover a bar for the numbers."
        right={
          <ul className="flex flex-wrap gap-3" aria-label="Legend">
            {ACTION_STATUSES.map((s) => (
              <li key={s} className="flex items-center gap-1.5 text-ui-sm text-muted-foreground">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: statusColor(s) }} aria-hidden />
                {STATUS_LABEL[s]}
              </li>
            ))}
          </ul>
        }
      />
      {data.length === 0 ? (
        <EmptyState title="No owners yet" hint="Owners appear here once actions are assigned." />
      ) : (
        <div style={{ height }} role="img" aria-label={`Stacked bar chart of action status for ${data.length} owners`}>
          <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height }}>
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }} barCategoryGap={8}>
              <CartesianGrid horizontal={false} stroke="hsl(var(--border))" strokeDasharray="2 4" />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="owner"
                width={112}
                tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <ChartTooltip cursor={{ fill: "hsl(var(--muted) / 0.5)" }} content={<OwnerTooltip />} />
              {ACTION_STATUSES.map((s, i) => (
                <Bar
                  key={s}
                  dataKey={s}
                  name={STATUS_LABEL[s]}
                  stackId="status"
                  fill={statusColor(s)}
                  stroke="hsl(var(--card))"
                  strokeWidth={2}
                  radius={i === ACTION_STATUSES.length - 1 ? [0, 4, 4, 0] : 0}
                  maxBarSize={22}
                  isAnimationActive
                  animationDuration={700}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------------------- new action form */

function NewActionForm({
  meetings,
  owners,
  defaultMeetingId,
  onCreated,
  onClose,
}: {
  meetings: Meeting[];
  owners: string[];
  defaultMeetingId: number | null;
  onCreated: (a: ActionItem) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [meetingId, setMeetingId] = useState<string>(String(defaultMeetingId ?? meetings[0]?.id ?? ""));
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    const o = owner.trim();
    if (!meetingId) return setError("Pick the meeting this action came from.");
    if (!t) return setError("Give the action a title.");
    if (!o) return setError("Who owns this action?");
    setBusy(true);
    setError(null);
    try {
      const { item } = await createAction({ meeting_id: Number(meetingId), title: t, owner: o });
      toast.push({ kind: "success", title: "Action created", detail: `“${item.title}” → ${item.owner}` });
      setTitle("");
      onCreated(item);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      toast.push({ kind: "error", title: "Couldn't create the action", detail: msg });
    } finally {
      setBusy(false);
    }
  }

  if (meetings.length === 0) {
    return (
      <Card className="p-4">
        <EmptyState
          title="Create a meeting first"
          hint="Every action belongs to the meeting it came out of."
          action={
            <Link to="/meetings" className="text-ui-sm font-semibold text-primary hover:underline">
              Go to Meetings
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <Card className="p-4" data-testid="new-action-form">
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)_minmax(0,1fr)_auto] md:items-end" noValidate>
        <Field label="Meeting" htmlFor="na-meeting">
          <select id="na-meeting" name="meeting_id" className={inputClass} value={meetingId} onChange={(e) => setMeetingId(e.target.value)}>
            {meetings.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} · {formatDate(m.held_on)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Title" htmlFor="na-title">
          <input
            id="na-title"
            name="title"
            className={inputClass}
            value={title}
            maxLength={300}
            placeholder="e.g. Send the revised forecast"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Owner" htmlFor="na-owner">
          <input
            id="na-owner"
            name="owner"
            className={inputClass}
            value={owner}
            maxLength={100}
            list="na-owner-list"
            placeholder="Name"
            onChange={(e) => setOwner(e.target.value)}
          />
          <datalist id="na-owner-list">
            {owners.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </Field>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Plus size={15} aria-hidden />}
            Create action
          </Button>
          <Button variant="ghost" onClick={onClose} aria-label="Close the new action form">
            <X size={15} aria-hidden />
          </Button>
        </div>
      </form>
      {error && (
        <div role="alert" data-testid="form-error" className="mt-3 rounded-lg border border-destructive/40 bg-destructive/8 px-3 py-2 text-ui-sm text-destructive">
          {error}
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------------------- page */

export default function Actions() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = (ACTION_STATUSES as string[]).includes(params.get("status") ?? "") ? (params.get("status") as ActionStatus) : "";
  const owner = params.get("owner") ?? "";
  const meetingParam = params.get("meeting_id");
  const meetingId = meetingParam && /^\d+$/.test(meetingParam) ? Number(meetingParam) : null;
  const q = params.get("q") ?? "";

  const [search, setSearch] = useState(q);
  const [showForm, setShowForm] = useState(false);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [knownOwners, setKnownOwners] = useState<string[]>([]);

  const summary = useAsync(getSummary, []);
  const meetings = useAsync(getMeetings, []);
  const actions = useAsync(() => getActions({ status, owner, meeting_id: meetingId, q }), [status, owner, meetingId, q]);

  function setParam(key: string, value: string | null) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  // Debounce the search box into ?q=
  useEffect(() => {
    if (search === q) return;
    const t = window.setTimeout(() => setParam("q", search.trim() || null), 300);
    return () => {
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Keep the owner dropdown stable: union of every owner we've seen (the backend may scope `owners` to the filter).
  useEffect(() => {
    const seen = new Set<string>(knownOwners);
    actions.data?.owners?.forEach((o) => seen.add(o));
    summary.data?.by_owner?.forEach((o) => seen.add(o.owner));
    if (seen.size !== knownOwners.length) setKnownOwners([...seen].sort());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions.data, summary.data]);

  const meetingList = meetings.data?.items ?? [];
  const activeMeeting = useMemo(() => meetingList.find((m) => m.id === meetingId), [meetingList, meetingId]);
  const hasFilters = Boolean(status || owner || meetingId || q);
  const items = actions.data?.items ?? [];

  async function changeStatus(a: ActionItem, next: ActionStatus) {
    if (next === a.status) return;
    setPendingId(a.id);
    try {
      const { item } = await updateAction(a.id, { status: next });
      actions.setData((prev) => prev && { ...prev, items: prev.items.map((x) => (x.id === item.id ? item : x)) });
      toast.push({ kind: "success", title: `Marked “${STATUS_LABEL[item.status]}”`, detail: item.title });
      summary.reload();
      meetings.reload();
    } catch (err) {
      toast.push({ kind: "error", title: "Couldn't change the status", detail: errorMessage(err) });
    } finally {
      setPendingId(null);
    }
  }

  function onCreated(item: ActionItem) {
    actions.reload();
    summary.reload();
    meetings.reload();
    setKnownOwners((o) => (o.includes(item.owner) ? o : [...o, item.owner].sort()));
  }

  function clearFilters() {
    setSearch("");
    setParams(new URLSearchParams(), { replace: true });
  }

  const s = summary.data;
  const source = actions.data?.source ?? s?.source;
  const sourceReason = actions.data?.source_reason ?? s?.source_reason;

  return (
    <div>
      <PageHeader
        title="Actions"
        icon={<ListChecks size={20} aria-hidden />}
        subtitle={
          s ? (
            <>
              {formatNumber(s.counts.total)} actions across {formatNumber(s.meetings)} meetings. Change a status inline —
              every write goes straight to the database branch this app is bound to.
            </>
          ) : (
            "Every action item that came out of a meeting, and who owns it."
          )
        }
        source={source}
        sourceReason={sourceReason}
        actions={
          <Button onClick={() => setShowForm((v) => !v)} aria-expanded={showForm} data-testid="new-action-toggle">
            <Plus size={15} aria-hidden /> New action
          </Button>
        }
      />

      {source === "synthetic" && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-ui-sm" role="status">
          <FlaskConical size={15} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <span>
            Showing <strong>synthetic fallback data</strong>
            {sourceReason ? ` — ${sourceReason}` : ""}. Changes can't be saved until Lakebase is reachable.
          </span>
        </div>
      )}

      <AnimatePresence initial={false}>
        {showForm && (
          <motion.div
            key="form"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
            className="mb-4 overflow-hidden"
          >
            {meetings.error ? (
              <ErrorBanner error={meetings.error} title="Couldn't load meetings for the form" onRetry={meetings.reload} />
            ) : meetings.loading && !meetings.data ? (
              <LoadingBlock rows={1} label="Loading meetings" />
            ) : (
              <NewActionForm
                meetings={meetingList}
                owners={knownOwners}
                defaultMeetingId={meetingId}
                onCreated={onCreated}
                onClose={() => setShowForm(false)}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* KPIs + chart */}
      {summary.error && !s ? (
        <ErrorBanner error={summary.error} title="Couldn't load the summary" onRetry={summary.reload} />
      ) : !s ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="loading">
          {ACTION_STATUSES.map((k) => (
            <Skeleton key={k} className="h-[118px] rounded-xl" />
          ))}
        </div>
      ) : (
        <KpiTiles summary={s} active={status} onPick={(v) => setParam("status", v || null)} />
      )}

      {s && s.by_owner.length > 0 && (
        <div className="mt-4">
          <OwnerChart summary={s} />
        </div>
      )}

      {/* Filters */}
      <Card className="mt-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.2fr_1.6fr_auto] lg:items-end" role="search">
          <Field label="Status" htmlFor="f-status">
            <select id="f-status" name="status" className={inputClass} value={status} onChange={(e) => setParam("status", e.target.value || null)}>
              <option value="">All statuses</option>
              {ACTION_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABEL[st]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Owner" htmlFor="f-owner">
            <select id="f-owner" name="owner" className={inputClass} value={owner} onChange={(e) => setParam("owner", e.target.value || null)}>
              <option value="">All owners</option>
              {(knownOwners.includes(owner) || !owner ? knownOwners : [...knownOwners, owner]).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Meeting" htmlFor="f-meeting">
            <select
              id="f-meeting"
              name="meeting_id"
              className={inputClass}
              value={meetingId ?? ""}
              onChange={(e) => setParam("meeting_id", e.target.value || null)}
            >
              <option value="">All meetings</option>
              {meetingId && !activeMeeting && <option value={meetingId}>Meeting #{meetingId}</option>}
              {meetingList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} · {formatDate(m.held_on)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Search titles" htmlFor="f-q">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                id="f-q"
                name="q"
                type="search"
                className={cx(inputClass, "pl-9")}
                placeholder="forecast, runbook…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </Field>
          <Button variant="outline" onClick={clearFilters} disabled={!hasFilters && !search}>
            Clear
          </Button>
        </div>
      </Card>

      {/* Table */}
      <section className="mt-4" aria-label="Action items">
        {actions.error && !actions.data ? (
          <ErrorBanner error={actions.error} title="Couldn't load actions" onRetry={actions.reload} />
        ) : !actions.data ? (
          <Card className="p-4">
            <LoadingBlock rows={6} label="Loading actions" />
          </Card>
        ) : items.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="No actions match these filters"
              hint="Try a different status, owner or search term."
              action={
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No actions yet"
              hint="Actions are the follow-ups agreed in a meeting. Create the first one."
              action={
                <Button size="sm" onClick={() => setShowForm(true)}>
                  <Plus size={14} aria-hidden /> New action
                </Button>
              }
            />
          )
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5 text-ui-sm text-muted-foreground">
              <span>
                Showing <strong className="text-foreground">{items.length}</strong> action{items.length === 1 ? "" : "s"}
                {activeMeeting && (
                  <>
                    {" "}from <strong className="text-foreground">{activeMeeting.title}</strong>
                  </>
                )}
                {items.length >= 200 && " (limit reached — narrow the filters)"}
              </span>
              <span className="flex items-center gap-2">
                {actions.loading && <LoaderCircle size={14} className="animate-spin" aria-label="Refreshing" />}
                {actions.data.source && <SourcePill source={actions.data.source} reason={actions.data.source_reason} compact label="Actions source" />}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-ui-base" data-testid="actions-table">
                <thead className="bg-muted/40 text-ui-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Title</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Owner</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Meeting</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((a, i) => (
                    <motion.tr
                      key={a.id}
                      data-testid="action-row"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3, ease: "easeOut", delay: Math.min(i, 20) * 0.015 }}
                      className="border-t border-border/70 hover:bg-muted/30"
                    >
                      <td className="max-w-[420px] px-4 py-2.5">
                        <div className="font-semibold">{a.title}</div>
                        {a.completed_at && (
                          <div className="text-ui-xs text-muted-foreground">completed {relativeTime(a.completed_at)}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <button
                          type="button"
                          className="rounded hover:text-primary hover:underline"
                          onClick={() => setParam("owner", a.owner)}
                          title={`Show only ${a.owner}'s actions`}
                        >
                          {a.owner}
                        </button>
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-2.5 text-muted-foreground">
                        <button
                          type="button"
                          className="truncate rounded hover:text-primary hover:underline"
                          onClick={() => setParam("meeting_id", String(a.meeting_id))}
                          title={`Show only actions from ${a.meeting_title}`}
                        >
                          {a.meeting_title}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <StatusBadge status={a.status} />
                          <select
                            aria-label={`Change status of “${a.title}”`}
                            data-testid={`status-select-${a.id}`}
                            className="h-7 rounded-md border border-input bg-background px-1.5 text-ui-sm"
                            value={a.status}
                            disabled={pendingId === a.id}
                            onChange={(e) => changeStatus(a, e.target.value as ActionStatus)}
                          >
                            {ACTION_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {STATUS_LABEL[st]}
                              </option>
                            ))}
                          </select>
                          {pendingId === a.id && <LoaderCircle size={14} className="animate-spin text-muted-foreground" aria-label="Saving" />}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground" title={formatDateTime(a.updated_at)}>
                        {relativeTime(a.updated_at)}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
        {!!actions.error && actions.data && (
          <div className="mt-3">
            <ErrorBanner error={actions.error} title="Couldn't refresh actions" onRetry={actions.reload} />
          </div>
        )}
      </section>
    </div>
  );
}
