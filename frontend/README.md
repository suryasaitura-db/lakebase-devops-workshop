# Action Tracker — frontend

React 19 + Vite + TypeScript (strict) + Tailwind CSS v4 (HSL design tokens) + framer-motion + lucide-react +
recharts + react-router-dom v7. The production build lands in `../app/static/`, which the FastAPI backend serves
(assets + SPA catch-all). The API contract is in [`../docs/API_CONTRACT.md`](../docs/API_CONTRACT.md).

```bash
cd frontend
npm install          # .npmrc points at the Databricks npm proxy (public npm is blocked)
npm run dev:mock     # Vite with VITE_MOCK=1: every /api call is answered by src/mocks.ts (no backend needed)
npm run dev          # Vite with /api proxied to the backend on http://localhost:8000
npm test             # vitest + Testing Library (jsdom) — always runs against the mocks
npm run build        # tsc --noEmit + vite build → ../app/static/index.html + ../app/static/assets/*
```

## Layout

| Path | What it is |
|---|---|
| `src/nav.tsx` | **The one array** that drives the sidebar *and* the routes |
| `src/api.ts` | Typed API client + TypeScript interfaces mirroring the contract |
| `src/mocks.ts` | Fixtures and an in-memory store for mock mode and tests (`mockControl` knobs for empty, failing and synthetic data) |
| `src/pages/*.tsx` | One file per tab: `HowItWorks`, `Actions`, `Meetings`, `DataBranch` |
| `src/components/` | Shell (`Layout`, `Navbar`, `Sidebar`), `ErrorBoundary`, `CapabilityGate`, `EnvironmentPill`, `FlowDiagram`, `ui.tsx` primitives |
| `src/lib/` | `useAsync`, meta context (`useMeta`), theme, toasts, date formatting |
| `src/index.css` | Design tokens (`--background`, `--primary`, `--db-teal`, …), progressive `--text-ui-*` type scale, `.glass`, `dash-flow` |

Every page renders a loading skeleton, an empty state, an `ErrorBanner` with retry, and the source pill for its
data (teal **Lakebase**, or amber **Synthetic** with the reason as a tooltip). Each page sits inside its own
`ErrorBoundary`, so a page that throws never blanks the app.

## How to add a tab

Example: the **Risk** tab, shown only when the branch's schema has it (`GET /api/meta` →
`capabilities.risk_board === true`).

**0. Add the API client function** in `src/api.ts`, with an interface that mirrors the endpoint:

```ts
export interface RiskRow { owner: string; overdue: number; due_this_week: number }
export interface RiskList extends Sourced { items: RiskRow[] }
export const getRisk = () => request<RiskList>("GET", "/api/risk");
```

(For `npm run dev:mock` and tests, add a `case "/api/risk":` to the GET switch in `src/mocks.ts`.)

**1. Add ONE page file**, `src/pages/Risk.tsx`. It needs a default export:

```tsx
import { ShieldAlert } from "lucide-react";
import { getRisk } from "../api";
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from "../components/ui";
import { useAsync } from "../lib/useAsync";

export default function Risk() {
  const risk = useAsync(getRisk, []);
  return (
    <div>
      <PageHeader title="Risk" icon={<ShieldAlert size={20} />} source={risk.data?.source} sourceReason={risk.data?.source_reason} />
      {risk.error && !risk.data ? <ErrorBanner error={risk.error} onRetry={risk.reload} />
        : !risk.data ? <LoadingBlock />
        : risk.data.items.length === 0 ? <EmptyState title="No risk yet" />
        : <ul>{risk.data.items.map((r) => <li key={r.owner}>{r.owner}: {r.overdue} overdue</li>)}</ul>}
    </div>
  );
}
```

**2. Add ONE nav entry** to the `NAV` array in `src/nav.tsx`:

```tsx
{ path: "/risk", label: "Risk", icon: ShieldAlert, element: lazy(() => import("./pages/Risk")), capability: "risk_board" },
```

and import the icon: `import { ShieldAlert } from "lucide-react";`.

That's it. The sidebar link and the route are generated from the entry. Because of `capability: "risk_board"`:
- **Capability false or missing:** the tab is hidden, and `/risk` shows a "This feature needs a newer schema on this branch" card.
- **Capability true:** the tab appears and the page renders.

Keep paths single-level (`/risk`). The bundle uses relative asset URLs (`base: "./"`).

## Mock mode and test knobs

`mockControl` in `src/mocks.ts` drives edge cases. It is reset before every test.

| Knob | Effect |
|---|---|
| `mockControl.empty = true` | Every list returns no rows |
| `mockControl.fail = ["/api/actions"]` | That endpoint returns HTTP 503 (`"*"` fails every endpoint) |
| `mockControl.failWrites = true` | POST and PATCH return 503 |
| `mockControl.source = "synthetic"`, `mockControl.sourceReason = "…"` | Payloads are labelled as synthetic |
| `mockControl.meta = { environment: "production", capabilities: { risk_board: true } }` | Overrides `/api/meta` |
| `mockControl.branch = { schema_diff: null }` | Overrides `/api/branch` |

The default mock is a **preview** deployment, `pr-12`, bound to Lakebase branch `pr-12`. Its fixtures:
- 10 meetings, 60 actions and 6 owners;
- 2 migrations `on_this_branch`, plus a non-empty `schema_diff`.
