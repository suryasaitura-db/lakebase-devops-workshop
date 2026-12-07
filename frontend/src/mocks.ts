// In-memory fixtures that answer the API contract when VITE_MOCK=1 (`npm run dev:mock`) and in vitest.
// The store is mutable, so creating meetings/actions and changing status works in mock mode too.
// Tests drive edge cases through `mockControl` (empty data, failing endpoints, failing writes, meta overrides).

import {
  ApiError,
  type ActionItem,
  type ActionStatus,
  type BranchPayload,
  type DataSource,
  type LinkList,
  type Meeting,
  type Meta,
  type ReleaseList,
  type Summary,
  ACTION_STATUSES,
} from "./api";

/* ----------------------------------------------------------------------------- control knobs */

export interface MockControl {
  /** Artificial latency per call (0 under vitest so tests stay fast). */
  latencyMs: number;
  /** Every list endpoint returns no rows; the branch payload has no migrations/tables. */
  empty: boolean;
  /** Path prefixes (no query string) that fail with HTTP 503. "*" fails everything. */
  fail: string[];
  /** POST/PATCH fail with HTTP 503 (Lakebase down for writes). */
  failWrites: boolean;
  /** Source stamped on every read payload. */
  source: DataSource;
  sourceReason: string | null;
  /** Shallow overrides merged over the default /api/meta payload. */
  meta: Partial<Meta>;
  /** Shallow overrides merged over the default /api/branch payload. */
  branch: Partial<BranchPayload>;
}

const IS_TEST = import.meta.env.MODE === "test";

function defaults(): MockControl {
  return {
    latencyMs: IS_TEST ? 0 : 280,
    empty: false,
    fail: [],
    failWrites: false,
    source: "lakebase",
    sourceReason: null,
    meta: {},
    branch: {},
  };
}

export const mockControl: MockControl = defaults();

/** Restore default knobs and rebuild the fixture store (call in test beforeEach). */
export function resetMocks(): void {
  Object.assign(mockControl, defaults());
  store = buildStore();
}

/* ----------------------------------------------------------------------------- fixture data */

export const MOCK_OWNERS = [
  "Priya Shah",
  "Dana Lee",
  "Marcus Chen",
  "Sofia Alvarez",
  "Kwame Mensah",
  "Elena Petrova",
] as const;

const MEETINGS: { title: string; organizer: string }[] = [
  { title: "Lakebase migration kickoff", organizer: "Dana Lee" },
  { title: "Supply review", organizer: "Priya Shah" },
  { title: "Release readiness", organizer: "Marcus Chen" },
  { title: "Customer escalation sync", organizer: "Sofia Alvarez" },
  { title: "Data governance council", organizer: "Elena Petrova" },
  { title: "Platform standup", organizer: "Kwame Mensah" },
  { title: "Quarterly planning", organizer: "Dana Lee" },
  { title: "Security review", organizer: "Marcus Chen" },
  { title: "Budget checkpoint", organizer: "Priya Shah" },
  { title: "Hiring loop debrief", organizer: "Sofia Alvarez" },
];

const ACTION_TITLES = [
  "Send revised demand forecast to finance",
  "Book the Lakebase branching deep-dive",
  "Draft the rollback runbook",
  "Confirm CI service principal permissions",
  "Share the schema diff with reviewers",
  "Archive last quarter's planning notes",
  "Collect latency numbers for the preview app",
  "Update the release checklist",
  "Review the PR template with the team",
  "Schedule the vendor contract renewal call",
  "Write the incident summary for the outage",
  "Validate row counts after the migration",
  "Add owner/due-date index to the backlog",
  "Clean up stale feature branches",
  "Publish the on-call rotation for December",
  "Prepare the exec readout slides",
  "Reconcile open POs with the supply plan",
  "Get sign-off on the data retention policy",
  "Pair with QA on the regression suite",
  "Document the preview-environment URL pattern",
  "Renew the TLS certificate for the API",
  "Estimate effort for the risk board",
  "Follow up with legal on DPA wording",
  "Rotate the deploy service principal secret",
  "Benchmark copy-on-write branch creation",
  "Triage the customer escalation tickets",
  "Set the budget guardrail alerts",
  "Interview loop feedback for the SRE role",
  "Turn on audit logging for the workspace",
  "Migrate the reporting job to serverless",
  "Write the test for the empty-meeting edge case",
  "Fix flaky integration test in CI",
  "Confirm the go-live date with stakeholders",
  "Close out the Q3 action items",
  "Add the provenance stamp to deployments",
  "Measure migration replay time on production",
  "Decide on the branch expiry policy",
  "Draft the workshop lab instructions",
  "Review access requests for the analytics team",
  "Size the production compute for peak load",
  "Share the meeting notes template",
  "Verify the backup restore drill",
  "Map the owners for unassigned actions",
  "Publish the API contract v1",
  "Spike: due dates and priority on actions",
  "Align on the definition of done",
  "Prepare the demo dataset",
  "Retire the legacy tracker spreadsheet",
  "Confirm SSO group mappings",
  "Run the load test against the preview app",
  "Write the post-merge cleanup script",
  "Investigate slow owner filter query",
  "Agree the naming convention for branches",
  "Check the cost dashboard for the pilot",
  "Book the retro for the migration",
  "Send the hiring decision to recruiting",
  "Draft the change-management email",
  "Verify the release tag on main",
  "Collect feedback from the pilot users",
  "Finalize the Q1 roadmap",
];

// Deterministic PRNG so fixtures (and tests) are stable.
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Store {
  meetings: Omit<Meeting, "action_count" | "open_count">[];
  actions: ActionItem[];
  nextMeetingId: number;
  nextActionId: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function buildStore(): Store {
  const rnd = prng(42);
  const now = Date.now();
  // 10 meetings, newest first, ~3 days apart.
  const meetings = MEETINGS.map((m, i) => {
    const held = now - (1 + i * 3) * DAY;
    return { id: 10 - i, title: m.title, organizer: m.organizer, held_on: ymd(held), created_at: iso(held + 2 * HOUR) };
  });
  // 60 actions spread over the meetings (older meetings have more done actions).
  const weights: [ActionStatus, number][] = [
    ["open", 0.36],
    ["in_progress", 0.24],
    ["blocked", 0.1],
    ["done", 0.3],
  ];
  // Uneven, realistic spread: 9, 7, 8, 5, 6, 4, 7, 5, 4, 5 actions per meeting (newest first) = 60.
  const perMeeting = [9, 7, 8, 5, 6, 4, 7, 5, 4, 5];
  const meetingOf = perMeeting.flatMap((n, mi) => Array.from({ length: n }, () => mi));
  const actions: ActionItem[] = ACTION_TITLES.map((title, i) => {
    const meeting = meetings[meetingOf[i] ?? i % meetings.length];
    const age = meetings.indexOf(meeting) / meetings.length; // 0 = newest
    const r = rnd() * (1 - age * 0.35) + age * 0.35;
    let acc = 0;
    let status: ActionStatus = "open";
    for (const [s, w] of weights) {
      acc += w;
      if (r <= acc) {
        status = s;
        break;
      }
    }
    const owner = MOCK_OWNERS[Math.floor(rnd() * MOCK_OWNERS.length)];
    const created = Date.parse(meeting.created_at) + Math.floor(rnd() * 50) * 60_000;
    const updated = Math.min(now - 5 * 60_000, created + Math.floor(rnd() * 5 * DAY));
    return {
      id: 101 + i,
      meeting_id: meeting.id,
      meeting_title: meeting.title,
      title,
      owner,
      status,
      created_at: iso(created),
      updated_at: iso(updated),
      completed_at: status === "done" ? iso(updated) : null,
    };
  });
  return { meetings, actions, nextMeetingId: 11, nextActionId: 101 + actions.length };
}

let store: Store = buildStore();

/* ----------------------------------------------------------------------------- payload builders */

function sourced() {
  return { source: mockControl.source, ...(mockControl.sourceReason ? { source_reason: mockControl.sourceReason } : {}) };
}

function defaultMeta(): Meta {
  return {
    app: "action-tracker",
    version: "1.0.0",
    git_sha: "9f3c2ab",
    environment: "preview",
    preview_id: "pr-12",
    lakebase: {
      project: "lbdw-action-tracker",
      branch: "pr-12",
      endpoint: "projects/lbdw-action-tracker/branches/pr-12/endpoints/primary",
      database: "databricks_postgres",
    },
    source: mockControl.source,
    source_reason: mockControl.sourceReason,
    capabilities: { risk_board: false },
    workspace_host: "https://fe-vm-hls-amer.cloud.databricks.com",
  };
}

function meetingRows(): Meeting[] {
  if (mockControl.empty) return [];
  return store.meetings
    .map((m) => {
      const acts = store.actions.filter((a) => a.meeting_id === m.id);
      return { ...m, action_count: acts.length, open_count: acts.filter((a) => a.status !== "done").length };
    })
    .sort((a, b) => b.held_on.localeCompare(a.held_on) || b.id - a.id);
}

function summary(): Summary {
  const acts = mockControl.empty ? [] : store.actions;
  const count = (s: ActionStatus, list = acts) => list.filter((a) => a.status === s).length;
  const owners = [...new Set(acts.map((a) => a.owner))].sort();
  return {
    ...sourced(),
    counts: {
      open: count("open"),
      in_progress: count("in_progress"),
      blocked: count("blocked"),
      done: count("done"),
      total: acts.length,
    },
    by_owner: owners.map((owner) => {
      const mine = acts.filter((a) => a.owner === owner);
      return {
        owner,
        open: count("open", mine),
        in_progress: count("in_progress", mine),
        blocked: count("blocked", mine),
        done: count("done", mine),
      };
    }),
    meetings: mockControl.empty ? 0 : store.meetings.length,
  };
}

function branchPayload(): BranchPayload {
  const now = Date.now();
  const forked = now - 48 * 60_000;
  const base: BranchPayload = {
    ...sourced(),
    branch: {
      name: "projects/lbdw-action-tracker/branches/pr-12",
      branch_id: "pr-12",
      parent: "production",
      forked_at: iso(forked),
      create_time: iso(forked + 2_000),
      expire_time: iso(forked + 2_000 + 4 * HOUR),
      is_protected: false,
      is_default: false,
      state: "READY",
      lookup: "api",
    },
    provenance: {
      git_sha: "9f3c2ab",
      git_ref: "feature/due-dates",
      pr_number: 12,
      deployed_by: "ci-deployer (service principal)",
      deployed_at: iso(forked + 3 * 60_000),
      preview_url: "https://lbdw-pr-12-7474652802624799.aws.databricksapps.com",
    },
    server: { version: "PostgreSQL 17.6", current_user: "6f1c2d9e-41b7-4c0e-9a55-2d1f0c7b8e31", database: "databricks_postgres" },
    schema_version: "V004",
    migrations: [
      { version: "V001", description: "tracker schema", applied_at: iso(now - 9 * DAY), applied_by: "dana.lee@example.com", execution_ms: 210, on_this_branch: false },
      { version: "V002", description: "meeting organizer and owner index", applied_at: iso(now - 4 * DAY), applied_by: "ci-deployer", execution_ms: 64, on_this_branch: false },
      { version: "V003", description: "due date and priority", applied_at: iso(forked + 60_000), applied_by: "ci-deployer", execution_ms: 95, on_this_branch: true },
      { version: "V004", description: "owner risk view", applied_at: iso(forked + 70_000), applied_by: "ci-deployer", execution_ms: 41, on_this_branch: true },
    ],
    schema_diff: {
      added_columns: ["action_item.due_date", "action_item.priority"],
      added_tables: ["v_owner_risk"],
      added_indexes: ["idx_action_item_owner_due"],
      removed: [],
    },
    tables: [
      {
        name: "action_item",
        kind: "table",
        rows: 412,
        size: "96 kB",
        columns: [
          { name: "id", type: "bigint", nullable: false, added_on_this_branch: false },
          { name: "meeting_id", type: "bigint", nullable: false, added_on_this_branch: false },
          { name: "title", type: "text", nullable: false, added_on_this_branch: false },
          { name: "owner", type: "text", nullable: false, added_on_this_branch: false },
          { name: "status", type: "text", nullable: false, added_on_this_branch: false },
          { name: "created_at", type: "timestamptz", nullable: false, added_on_this_branch: false },
          { name: "updated_at", type: "timestamptz", nullable: false, added_on_this_branch: false },
          { name: "completed_at", type: "timestamptz", nullable: true, added_on_this_branch: false },
          { name: "due_date", type: "date", nullable: true, added_on_this_branch: true },
          { name: "priority", type: "smallint", nullable: true, added_on_this_branch: true },
        ],
      },
      {
        name: "meeting",
        kind: "table",
        rows: 42,
        size: "24 kB",
        columns: [
          { name: "id", type: "bigint", nullable: false, added_on_this_branch: false },
          { name: "title", type: "text", nullable: false, added_on_this_branch: false },
          { name: "held_on", type: "date", nullable: false, added_on_this_branch: false },
          { name: "organizer", type: "text", nullable: false, added_on_this_branch: false },
          { name: "created_at", type: "timestamptz", nullable: false, added_on_this_branch: false },
        ],
      },
      {
        name: "v_owner_risk",
        kind: "view",
        rows: 6,
        size: null,
        columns: [
          { name: "owner", type: "text", nullable: true, added_on_this_branch: true },
          { name: "overdue", type: "bigint", nullable: true, added_on_this_branch: true },
          { name: "due_this_week", type: "bigint", nullable: true, added_on_this_branch: true },
        ],
      },
      {
        name: "schema_history",
        kind: "table",
        rows: 4,
        size: "16 kB",
        columns: [
          { name: "version", type: "text", nullable: false, added_on_this_branch: false },
          { name: "description", type: "text", nullable: false, added_on_this_branch: false },
          { name: "applied_at", type: "timestamptz", nullable: false, added_on_this_branch: false },
          { name: "applied_by", type: "text", nullable: false, added_on_this_branch: false },
          { name: "execution_ms", type: "integer", nullable: true, added_on_this_branch: false },
        ],
      },
    ],
  };
  if (mockControl.empty) {
    base.provenance = null;
    base.server = null;
    base.schema_version = null;
    base.migrations = [];
    base.schema_diff = null;
    base.tables = [];
  }
  return { ...base, ...mockControl.branch };
}

function releases(): ReleaseList {
  const now = Date.now();
  if (mockControl.empty) return { ...sourced(), items: [] };
  return {
    ...sourced(),
    items: [
      { id: 2, git_sha: "4d81e07", schema_version: "V002", migrations: ["V002"], released_by: "ci-deployer", released_at: iso(now - 4 * DAY + HOUR), rollback_branch: "pre-release-4d81e07", notes: "Meeting organizer + owner index" },
      { id: 1, git_sha: "1a2b3c4", schema_version: "V001", migrations: ["V001"], released_by: "dana.lee@example.com", released_at: iso(now - 9 * DAY + HOUR), rollback_branch: null, notes: "Initial release: meetings and actions" },
    ],
  };
}

function links(): LinkList {
  if (mockControl.empty) return { items: [], note: null };
  const host = "https://fe-vm-hls-amer.cloud.databricks.com";
  return {
    items: [
      { group: "Lakebase", label: "Project lbdw-action-tracker", url: `${host}/lakebase/projects/lbdw-action-tracker` },
      { group: "Lakebase", label: "Branch pr-12 (this app's database)", url: `${host}/lakebase/projects/lbdw-action-tracker/branches/pr-12` },
      { group: "Lakebase", label: "Branch production (parent)", url: `${host}/lakebase/projects/lbdw-action-tracker/branches/production` },
      { group: "App", label: "This app (lbdw-pr-12)", url: `${host}/apps/lbdw-pr-12` },
      { group: "App", label: "Production app (lbdw-action-tracker)", url: `${host}/apps/lbdw-action-tracker` },
      { group: "Delivery", label: "Pull request #12", url: "https://github.com/example/lakebase-devops-workshop/pull/12" },
      { group: "Delivery", label: "Git commit 9f3c2ab", url: "https://github.com/example/lakebase-devops-workshop/commit/9f3c2ab" },
    ],
    note: "Links open in a new tab and use your own permissions.",
  };
}

/* ----------------------------------------------------------------------------- router */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function bad(path: string, detail: string): never {
  throw new ApiError(400, detail, path);
}

function str(body: Record<string, unknown>, key: string, max: number, path: string): string {
  const v = body[key];
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) bad(path, `${key} must be 1-${max} characters`);
  return v.trim();
}

export async function mockRequest<T>(method: string, rawPath: string, body?: unknown): Promise<T> {
  const url = new URL(rawPath, "http://mock.local");
  const path = url.pathname;
  if (mockControl.latencyMs) await sleep(mockControl.latencyMs + Math.random() * 120);
  else await Promise.resolve();

  if (mockControl.fail.some((p) => p === "*" || path.startsWith(p))) {
    throw new ApiError(503, "Lakebase is unreachable (mock failure)", path);
  }
  const isWrite = method !== "GET";
  if (isWrite && mockControl.failWrites) {
    throw new ApiError(503, "The database is unavailable — writes are paused (mock)", path);
  }
  const b = (body ?? {}) as Record<string, unknown>;

  if (method === "GET") {
    switch (path) {
      case "/api/health":
        return { ok: true, db: "up" } as T;
      case "/api/meta":
        return { ...defaultMeta(), ...mockControl.meta } as T;
      case "/api/summary":
        return summary() as T;
      case "/api/meetings":
        return { ...sourced(), items: meetingRows() } as T;
      case "/api/actions": {
        const sp = url.searchParams;
        const status = sp.get("status");
        const owner = sp.get("owner");
        const meetingId = sp.get("meeting_id");
        const q = sp.get("q")?.toLowerCase();
        const limit = Number(sp.get("limit") ?? 200);
        const all = mockControl.empty ? [] : store.actions;
        const items = all
          .filter((a) => !status || a.status === status)
          .filter((a) => !owner || a.owner === owner)
          .filter((a) => !meetingId || a.meeting_id === Number(meetingId))
          .filter((a) => !q || a.title.toLowerCase().includes(q))
          .sort((x, y) => y.updated_at.localeCompare(x.updated_at))
          .slice(0, limit);
        return { ...sourced(), items, owners: [...new Set(all.map((a) => a.owner))].sort() } as T;
      }
      case "/api/branch":
        return branchPayload() as T;
      case "/api/releases":
        return releases() as T;
      case "/api/links":
        return links() as T;
      case "/api/risk":
        return riskReport() as T;
    }
  }

  if (method === "POST" && path === "/api/meetings") {
    const title = str(b, "title", 200, path);
    const organizer = str(b, "organizer", 100, path);
    const held_on = typeof b.held_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.held_on) ? b.held_on : bad(path, "held_on must be YYYY-MM-DD");
    const row = { id: store.nextMeetingId++, title, organizer, held_on, created_at: iso(Date.now()) };
    store.meetings.unshift(row);
    return { item: { ...row, action_count: 0, open_count: 0 } } as T;
  }

  if (method === "POST" && path === "/api/actions") {
    const meetingId = Number(b.meeting_id);
    const meeting = store.meetings.find((m) => m.id === meetingId);
    if (!meeting) bad(path, `meeting_id ${String(b.meeting_id)} does not exist`);
    const title = str(b, "title", 300, path);
    const owner = str(b, "owner", 100, path);
    const ts = iso(Date.now());
    const row: ActionItem = {
      id: store.nextActionId++,
      meeting_id: meeting.id,
      meeting_title: meeting.title,
      title,
      owner,
      status: "open",
      created_at: ts,
      updated_at: ts,
      completed_at: null,
    };
    store.actions.unshift(row);
    return { item: row } as T;
  }

  const patchMatch = path.match(/^\/api\/actions\/(\d+)$/);
  if (method === "PATCH" && patchMatch) {
    const row = store.actions.find((a) => a.id === Number(patchMatch[1]));
    if (!row) throw new ApiError(404, `action ${patchMatch[1]} not found`, path);
    if (b.status !== undefined) {
      if (!ACTION_STATUSES.includes(b.status as ActionStatus)) bad(path, `status must be one of ${ACTION_STATUSES.join(", ")}`);
      row.status = b.status as ActionStatus;
      row.completed_at = row.status === "done" ? iso(Date.now()) : null;
    }
    if (b.owner !== undefined) row.owner = str(b, "owner", 100, path);
    if (b.title !== undefined) row.title = str(b, "title", 300, path);
    row.updated_at = iso(Date.now());
    return { item: { ...row } } as T;
  }

  throw new ApiError(404, `No mock for ${method} ${path}`, path);
}


/* ----------------------------------------------------------------------------- risk (V003+) */
const PRIORITY_DAYS = { critical: 3, high: 7, medium: 14, low: 30 } as const;
const PRIORITY_WEIGHT = { critical: 8, high: 4, medium: 2, low: 1 } as const;

function riskReport() {
  if (mockControl.empty) return { ...sourced(), available: true, owners: [], overdue: [], totals: {} };
  const today = Date.now();
  const rows = store.actions.map((a, i) => {
    const priority: keyof typeof PRIORITY_DAYS =
      a.status === "blocked" ? "high" : (["low", "medium", "medium", "critical"] as const)[i % 4];
    const due = new Date(Date.parse(a.created_at) + PRIORITY_DAYS[priority] * 86_400_000);
    const days = Math.floor((today - due.getTime()) / 86_400_000);
    return { ...a, priority, due_date: due.toISOString().slice(0, 10), days_overdue: days };
  });
  const open = rows.filter((r) => r.status !== "done");
  const owners = [...new Set(rows.map((r) => r.owner))].map((owner) => {
    const mine = open.filter((r) => r.owner === owner);
    const overdue = mine.filter((r) => r.days_overdue > 0);
    const blocked = rows.filter((r) => r.owner === owner && r.status === "blocked").length;
    return {
      owner, open: mine.length, overdue: overdue.length,
      due_7d: mine.filter((r) => r.days_overdue <= 0 && r.days_overdue > -7).length, blocked,
      risk_score: overdue.reduce((n, r) => n + PRIORITY_WEIGHT[r.priority], 0) + 3 * blocked,
    };
  }).sort((x, y) => y.risk_score - x.risk_score || y.overdue - x.overdue);
  const overdue = open.filter((r) => r.days_overdue > 0).sort((x, y) => y.days_overdue - x.days_overdue).slice(0, 25);
  const sum = (k: "open" | "overdue" | "due_7d" | "blocked") => owners.reduce((n, o) => n + o[k], 0);
  return {
    ...sourced(), available: true, owners, overdue,
    totals: { open: sum("open"), overdue: sum("overdue"), due_7d: sum("due_7d"), blocked: sum("blocked"),
              owners_at_risk: owners.filter((o) => o.risk_score > 0).length },
  };
}
