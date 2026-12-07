import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CalendarDays, LoaderCircle, Plus, UserRound, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { createMeeting, getMeetings, type Meeting } from "../api";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  hoverSpring,
  inputClass,
  PageHeader,
  Skeleton,
} from "../components/ui";
import { formatDate, relativeTime, todayYmd } from "../lib/format";
import { useToast } from "../lib/toast";
import { errorMessage, useAsync } from "../lib/useAsync";

function NewMeetingForm({ onCreated, onClose }: { onCreated: (m: Meeting) => void; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [heldOn, setHeldOn] = useState(todayYmd());
  const [organizer, setOrganizer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    const o = organizer.trim();
    if (!t) return setError("Give the meeting a title.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(heldOn)) return setError("Pick the date the meeting was held.");
    if (!o) return setError("Who organized the meeting?");
    setBusy(true);
    setError(null);
    try {
      const { item } = await createMeeting({ title: t, held_on: heldOn, organizer: o });
      toast.push({ kind: "success", title: "Meeting created", detail: `${item.title} · ${formatDate(item.held_on)}` });
      setTitle("");
      onCreated(item);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      toast.push({ kind: "error", title: "Couldn't create the meeting", detail: msg });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-4" data-testid="new-meeting-form">
      <form onSubmit={submit} noValidate className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] md:items-end">
        <Field label="Title" htmlFor="nm-title">
          <input
            id="nm-title"
            name="title"
            className={inputClass}
            value={title}
            maxLength={200}
            placeholder="e.g. Supply review"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Held on" htmlFor="nm-date">
          <input id="nm-date" name="held_on" type="date" className={inputClass} value={heldOn} onChange={(e) => setHeldOn(e.target.value)} />
        </Field>
        <Field label="Organizer" htmlFor="nm-organizer">
          <input
            id="nm-organizer"
            name="organizer"
            className={inputClass}
            value={organizer}
            maxLength={100}
            placeholder="Name"
            onChange={(e) => setOrganizer(e.target.value)}
          />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Plus size={15} aria-hidden />}
            Create meeting
          </Button>
          <Button variant="ghost" onClick={onClose} aria-label="Close the new meeting form">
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

function MeetingCard({ m, index, onOpen }: { m: Meeting; index: number; onOpen: () => void }) {
  const openPct = m.action_count ? Math.round((m.open_count / m.action_count) * 100) : 0;
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      data-testid="meeting-card"
      aria-label={`${m.title}, ${formatDate(m.held_on)}: ${m.action_count} actions, ${m.open_count} open. Show its actions.`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut", delay: Math.min(index, 12) * 0.04 }}
      whileHover={{ y: -4, transition: hoverSpring }}
      whileTap={{ scale: 0.985 }}
      className="group flex flex-col rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/50"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-ui-md font-bold">{m.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-ui-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={13} aria-hidden /> {formatDate(m.held_on)}
            </span>
            <span className="inline-flex items-center gap-1">
              <UserRound size={13} aria-hidden /> {m.organizer}
            </span>
          </div>
        </div>
        <ArrowRight size={16} className="mt-1 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-primary" aria-hidden />
      </div>
      <div className="mt-4 flex items-end gap-6">
        <div>
          <div className="text-[1.7rem] font-extrabold leading-none tabular-nums">{m.action_count}</div>
          <div className="mt-1 text-ui-xs uppercase tracking-wider text-muted-foreground">actions</div>
        </div>
        <div>
          <div className="text-[1.7rem] font-extrabold leading-none tabular-nums" style={{ color: m.open_count ? "hsl(var(--status-open))" : undefined }}>
            {m.open_count}
          </div>
          <div className="mt-1 text-ui-xs uppercase tracking-wider text-muted-foreground">open</div>
        </div>
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden title={`${openPct}% open`}>
        <div className="h-full rounded-full" style={{ width: `${openPct}%`, background: "hsl(var(--status-open))" }} />
      </div>
      <div className="mt-2 text-ui-xs text-muted-foreground">logged {relativeTime(m.created_at)}</div>
    </motion.button>
  );
}

export default function Meetings() {
  const navigate = useNavigate();
  const meetings = useAsync(getMeetings, []);
  const [showForm, setShowForm] = useState(false);
  const items = meetings.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Meetings"
        icon={<CalendarDays size={20} aria-hidden />}
        subtitle="Every meeting and the follow-ups it produced. Open a meeting to see its actions."
        source={meetings.data?.source}
        sourceReason={meetings.data?.source_reason}
        actions={
          <Button onClick={() => setShowForm((v) => !v)} aria-expanded={showForm} data-testid="new-meeting-toggle">
            <Plus size={15} aria-hidden /> New meeting
          </Button>
        }
      />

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
            <NewMeetingForm
              onCreated={(m) => {
                meetings.setData((prev) => prev && { ...prev, items: [m, ...prev.items.filter((x) => x.id !== m.id)].sort((a, b) => b.held_on.localeCompare(a.held_on)) });
                meetings.reload();
              }}
              onClose={() => setShowForm(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {meetings.error && !meetings.data ? (
        <ErrorBanner error={meetings.error} title="Couldn't load meetings" onRetry={meetings.reload} />
      ) : !meetings.data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="loading">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[168px] rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={20} aria-hidden />}
          title="No meetings yet"
          hint="Log a meeting, then capture the actions that came out of it."
          action={
            <Button size="sm" onClick={() => setShowForm(true)}>
              <Plus size={14} aria-hidden /> New meeting
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" data-testid="meetings-grid">
          {items.map((m, i) => (
            <MeetingCard key={m.id} m={m} index={i} onOpen={() => navigate(`/actions?meeting_id=${m.id}`)} />
          ))}
        </div>
      )}
      {!!meetings.error && meetings.data && (
        <div className="mt-3">
          <ErrorBanner error={meetings.error} title="Couldn't refresh meetings" onRetry={meetings.reload} />
        </div>
      )}
    </div>
  );
}
