import { motion } from "framer-motion";
import { Database, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { NavLink } from "react-router-dom";
import { type NavItem, visibleNav } from "../nav";
import { useMeta } from "../lib/meta";
import { cx } from "./ui";

export const SIDEBAR_KEY = "at-sidebar-collapsed";

export function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

export function NavList({
  items,
  collapsed = false,
  onNavigate,
}: {
  items: NavItem[];
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { meta } = useMeta();
  const visible = visibleNav(items, meta?.capabilities);
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {visible.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.path}
            to={item.path}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            aria-label={collapsed ? item.label : undefined}
            data-testid={`nav-${item.path.replace(/^\//, "")}`}
            className={({ isActive }) =>
              cx(
                "group relative flex h-10 items-center gap-3 rounded-lg px-3 text-ui-base font-semibold transition-colors",
                isActive
                  ? "bg-sidebar-accent text-sidebar-foreground"
                  : "text-sidebar-muted hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                collapsed && "justify-center px-0",
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="nav-active"
                    className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-sidebar-primary"
                    transition={{ type: "spring", stiffness: 520, damping: 34 }}
                  />
                )}
                <Icon size={18} aria-hidden className={cx("shrink-0", isActive && "text-sidebar-primary")} />
                {!collapsed && <span className="truncate">{item.label}</span>}
                {!collapsed && item.capability && (
                  <span className="ml-auto rounded-full bg-teal/15 px-1.5 text-[10px] font-bold uppercase text-teal">new</span>
                )}
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}

export function BranchFooter({ collapsed = false }: { collapsed?: boolean }) {
  const { meta } = useMeta();
  if (!meta?.lakebase) return null;
  if (collapsed)
    return (
      <div className="grid place-items-center text-teal" title={`Database branch: ${meta.lakebase.branch}`}>
        <Database size={16} aria-hidden />
      </div>
    );
  return (
    <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/50 p-3 text-ui-xs">
      <div className="flex items-center gap-1.5 font-semibold text-sidebar-muted">
        <Database size={13} className="text-teal" aria-hidden /> Database
      </div>
      <div className="mt-1 truncate font-mono text-sidebar-foreground" title={meta.lakebase.project}>
        {meta.lakebase.project}
      </div>
      <div className="truncate font-mono text-teal" title={meta.lakebase.endpoint}>
        ↳ {meta.lakebase.branch}
      </div>
    </div>
  );
}

export default function Sidebar({
  items,
  collapsed,
  onToggle,
}: {
  items: NavItem[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <motion.aside
      data-testid="sidebar"
      data-collapsed={collapsed ? "true" : "false"}
      animate={{ width: collapsed ? 68 : 240 }}
      initial={false}
      transition={{ type: "spring", stiffness: 260, damping: 32 }}
      className="hidden shrink-0 flex-col justify-between border-r border-sidebar-border bg-sidebar p-3 md:flex"
    >
      <NavList items={items} collapsed={collapsed} />
      <div className="flex flex-col gap-3">
        <BranchFooter collapsed={collapsed} />
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          data-testid="sidebar-toggle"
          className={cx(
            "flex h-9 items-center gap-2 rounded-lg px-3 text-ui-sm font-semibold text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
            collapsed && "justify-center px-0",
          )}
        >
          {collapsed ? <PanelLeftOpen size={17} aria-hidden /> : <PanelLeftClose size={17} aria-hidden />}
          {!collapsed && "Collapse"}
        </button>
      </div>
    </motion.aside>
  );
}
