import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { CalendarDays, GitBranch, ListChecks, ShieldAlert, Workflow, type LucideIcon } from "lucide-react";

// ONE array drives the sidebar AND the routes. To add a tab: add a page file under src/pages/ and one
// entry here (see frontend/README.md → "How to add a tab").
//
// `capability` (optional) gates the entry on GET /api/meta → capabilities[capability] === true:
//   - false/missing → the entry is hidden from the sidebar, and its route renders a friendly
//     "This feature needs a newer schema on this branch" card instead of the page;
//   - true          → the entry and the page appear.
// Keep paths single-level ("/risk", not "/risk/board") — the bundle uses relative asset URLs.

export interface NavItem {
  /** Route path, single level, e.g. "/risk". */
  path: string;
  /** Sidebar label (also used in error/capability messages). */
  label: string;
  /** lucide-react icon component. */
  icon: LucideIcon;
  /** The page, lazy-loaded: lazy(() => import("./pages/MyPage")). */
  element: LazyExoticComponent<ComponentType>;
  /** Show only when meta.capabilities[capability] === true. */
  capability?: string;
}

export const NAV: NavItem[] = [
  { path: "/how-it-works", label: "How It Works", icon: Workflow, element: lazy(() => import("./pages/HowItWorks")) },
  { path: "/actions", label: "Actions", icon: ListChecks, element: lazy(() => import("./pages/Actions")) },
  { path: "/meetings", label: "Meetings", icon: CalendarDays, element: lazy(() => import("./pages/Meetings")) },
  { path: "/risk", label: "Risk", icon: ShieldAlert, element: lazy(() => import("./pages/Risk")), capability: "risk_board" },
  { path: "/branch", label: "Data Branch", icon: GitBranch, element: lazy(() => import("./pages/DataBranch")) },
];

/** Entries the sidebar shows for the given capabilities (capability-less entries always show). */
export function visibleNav(items: NavItem[], capabilities: Record<string, boolean> | undefined): NavItem[] {
  return items.filter((item) => !item.capability || capabilities?.[item.capability] === true);
}
