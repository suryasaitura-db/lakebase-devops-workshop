// Typed client for the Action Tracker backend (docs/API_CONTRACT.md, v1).
// Same origin, every path under /api. In mock mode (VITE_MOCK=1, and always under vitest) the
// same functions are answered by the in-memory fixtures in ./mocks.ts, so pages never know.

/* ----------------------------------------------------------------------------- types */

export type DataSource = "lakebase" | "synthetic";
export type Environment = "production" | "preview" | "local";
export type ActionStatus = "open" | "in_progress" | "blocked" | "done";

export const ACTION_STATUSES: ActionStatus[] = ["open", "in_progress", "blocked", "done"];
export const STATUS_LABEL: Record<ActionStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

/** Every list/read payload carries where its data came from. */
export interface Sourced {
  source: DataSource;
  source_reason?: string | null;
}

export interface Health {
  ok: boolean;
  db: "up" | "down";
}

export interface LakebaseBinding {
  project: string;
  branch: string;
  endpoint: string;
  database: string;
}

export interface Meta extends Sourced {
  app: string;
  version: string;
  git_sha: string;
  environment: Environment;
  preview_id: string | null;
  lakebase: LakebaseBinding;
  capabilities: Record<string, boolean>;
  workspace_host: string;
}

export interface StatusCounts {
  open: number;
  in_progress: number;
  blocked: number;
  done: number;
}

export interface OwnerCounts extends StatusCounts {
  owner: string;
}

export interface Summary extends Sourced {
  counts: StatusCounts & { total: number };
  by_owner: OwnerCounts[];
  meetings: number;
}

export interface Meeting {
  id: number;
  title: string;
  held_on: string; // YYYY-MM-DD
  organizer: string;
  action_count: number;
  open_count: number;
  created_at: string;
}

export interface MeetingList extends Sourced {
  items: Meeting[];
}

export interface NewMeeting {
  title: string;
  held_on: string;
  organizer: string;
}

export interface ActionItem {
  id: number;
  meeting_id: number;
  meeting_title: string;
  title: string;
  owner: string;
  status: ActionStatus;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface ActionList extends Sourced {
  items: ActionItem[];
  owners: string[];
}

export interface ActionFilters {
  status?: ActionStatus | "";
  owner?: string;
  meeting_id?: number | null;
  q?: string;
  limit?: number;
}

export interface NewAction {
  meeting_id: number;
  title: string;
  owner: string;
}

export type ActionPatch = Partial<Pick<ActionItem, "status" | "owner" | "title">>;

export interface BranchInfo {
  name: string;
  branch_id: string;
  parent: string | null;
  forked_at: string | null;
  create_time: string | null;
  expire_time: string | null;
  is_protected: boolean;
  is_default: boolean;
  state: string;
  lookup: "api" | "stamp" | "unavailable";
}

export interface Provenance {
  git_sha: string | null;
  git_ref: string | null;
  pr_number: number | null;
  deployed_by: string | null;
  deployed_at: string | null;
  preview_url: string | null;
}

export interface ServerInfo {
  version: string;
  current_user: string;
  database: string;
}

export interface Migration {
  version: string;
  description: string;
  applied_at: string | null;
  applied_by: string | null;
  execution_ms: number | null;
  on_this_branch: boolean;
}

export interface SchemaDiff {
  added_columns: string[];
  added_tables: string[];
  added_indexes: string[];
  removed: string[];
}

export interface TableColumn {
  name: string;
  type: string;
  nullable: boolean;
  added_on_this_branch: boolean;
}

export interface TableInfo {
  name: string;
  kind: string; // "table" | "view" | ...
  rows: number | null;
  size: string | null;
  columns: TableColumn[];
}

export interface BranchPayload extends Sourced {
  branch: BranchInfo;
  provenance: Provenance | null;
  server: ServerInfo | null;
  schema_version: string | null;
  migrations: Migration[];
  schema_diff: SchemaDiff | null;
  tables: TableInfo[];
}

export interface Release {
  id: number;
  git_sha: string;
  schema_version: string;
  migrations: string[];
  released_by: string;
  released_at: string;
  rollback_branch: string | null;
  notes: string | null;
}

export interface ReleaseList extends Sourced {
  items: Release[];
}

export interface LinkItem {
  group: string;
  label: string;
  url: string;
}

export interface LinkList {
  items: LinkItem[];
  note?: string | null;
}

/* ----------------------------------------------------------------------------- transport */

export const IS_MOCK: boolean = import.meta.env.VITE_MOCK === "1" || import.meta.env.MODE === "test";

/** Thrown for any non-2xx response (or network failure, status 0). `detail` is human readable. */
export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly path: string;

  constructor(status: number, detail: string, path: string) {
    super(status ? `${detail} (HTTP ${status})` : detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.path = path;
  }
}

type Method = "GET" | "POST" | "PATCH";

/** Turn a FastAPI error body ({detail: str} or {detail: [{loc,msg}]}) or plain text into one line. */
export function errorDetail(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "detail" in body) {
    const d = (body as { detail: unknown }).detail;
    if (typeof d === "string" && d.trim()) return d;
    if (Array.isArray(d)) {
      const parts = d
        .map((e) => {
          if (e && typeof e === "object") {
            const loc = Array.isArray((e as { loc?: unknown }).loc)
              ? ((e as { loc: unknown[] }).loc.filter((x) => x !== "body").join("."))
              : "";
            const msg = String((e as { msg?: unknown }).msg ?? "");
            return loc ? `${loc}: ${msg}` : msg;
          }
          return String(e);
        })
        .filter(Boolean);
      if (parts.length) return parts.join("; ");
    }
  }
  if (typeof body === "string" && body.trim()) return body.trim().slice(0, 240);
  return fallback;
}

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  if (IS_MOCK) {
    const { mockRequest } = await import("./mocks");
    return mockRequest<T>(method, path, body);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch (e) {
    throw new ApiError(0, `Network error calling ${path}: ${e instanceof Error ? e.message : String(e)}`, path);
  }
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON (e.g. a proxy error page) — keep the text */
  }
  if (!res.ok) {
    const fallback =
      res.status === 503
        ? "The database is unavailable right now — writes are paused"
        : res.status === 404
          ? "Not found"
          : `${method} ${path} failed`;
    throw new ApiError(res.status, errorDetail(parsed, fallback), path);
  }
  return parsed as T;
}

function qs(params: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/* ----------------------------------------------------------------------------- endpoints */

export const getHealth = () => request<Health>("GET", "/api/health");
export const getMeta = () => request<Meta>("GET", "/api/meta");
export const getSummary = () => request<Summary>("GET", "/api/summary");

export const getMeetings = () => request<MeetingList>("GET", "/api/meetings");
export const createMeeting = (m: NewMeeting) => request<{ item: Meeting }>("POST", "/api/meetings", m);

export const getActions = (f: ActionFilters = {}) =>
  request<ActionList>(
    "GET",
    `/api/actions${qs({ status: f.status, owner: f.owner, meeting_id: f.meeting_id, q: f.q, limit: f.limit })}`,
  );
export const createAction = (a: NewAction) => request<{ item: ActionItem }>("POST", "/api/actions", a);
export const updateAction = (id: number, patch: ActionPatch) =>
  request<{ item: ActionItem }>("PATCH", `/api/actions/${id}`, patch);

export const getBranch = () => request<BranchPayload>("GET", "/api/branch");
export const getReleases = () => request<ReleaseList>("GET", "/api/releases");

// Risk board (feature/risk-board, schema V003+). Hidden unless meta.capabilities.risk_board.
export type Priority = "low" | "medium" | "high" | "critical";
export interface OwnerRisk { owner: string; open: number; overdue: number; due_7d: number; blocked: number; risk_score: number }
export interface OverdueItem extends ActionItem { due_date: string; priority: Priority; days_overdue: number }
export interface RiskTotals { open?: number; overdue?: number; due_7d?: number; blocked?: number; owners_at_risk?: number }
export interface RiskReport extends Sourced { available: boolean; owners: OwnerRisk[]; overdue: OverdueItem[]; totals: RiskTotals }
export const getRisk = () => request<RiskReport>("GET", "/api/risk");
export const getLinks = () => request<LinkList>("GET", "/api/links");
