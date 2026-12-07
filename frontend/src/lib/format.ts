// Small, dependency-free date helpers. All API timestamps are RFC 3339 UTC; dates are YYYY-MM-DD.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "3h 12m", "2d 4h", "45m", "<1m" for a positive duration in ms. */
export function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < MIN) return "<1m";
  const d = Math.floor(abs / DAY);
  const h = Math.floor((abs % DAY) / HOUR);
  const m = Math.floor((abs % HOUR) / MIN);
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

/** "5m ago", "3h ago", "2d ago" or "in 3h 12m" (future). */
export function relativeTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const diff = t - now;
  if (Math.abs(diff) < MIN) return "just now";
  if (diff > 0) return `in ${formatDuration(diff)}`;
  const abs = -diff;
  if (abs < HOUR) return `${Math.floor(abs / MIN)}m ago`;
  if (abs < DAY) return `${Math.floor(abs / HOUR)}h ago`;
  if (abs < 30 * DAY) return `${Math.floor(abs / DAY)}d ago`;
  return formatDate(iso.slice(0, 10));
}

/** "expires in 3h 12m" / "expired 5m ago" / "no expiry". */
export function expiresLabel(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "no expiry";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return `expires ${iso}`;
  const diff = t - now;
  return diff > 0 ? `expires in ${formatDuration(diff)}` : `expired ${formatDuration(diff)} ago`;
}

/** "Dec 7, 2026, 18:03 UTC" */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }) + " UTC"
  );
}

/** "Nov 20, 2026" for a YYYY-MM-DD date (no timezone shift). */
export function formatDate(ymd: string | null | undefined): string {
  if (!ymd) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Today's date as YYYY-MM-DD in the browser's local timezone (for date inputs). */
export function todayYmd(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-US");
}
