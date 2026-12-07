import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import type { NavItem } from "../nav";
import Navbar from "./Navbar";
import Sidebar, { BranchFooter, NavList, readCollapsed, SIDEBAR_KEY } from "./Sidebar";

// Shell: fixed top navbar + collapsible left sidebar (persisted) + ONE scrolling <main>.
// Below md the sidebar becomes an overlay drawer opened from the navbar.

export default function Layout({ nav, children }: { nav: NavItem[]; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <a
        href="#main"
        className="sr-only z-50 rounded bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
      >
        Skip to content
      </a>
      <Navbar onMenu={() => setMobileOpen(true)} />
      <div className="flex min-h-0 flex-1">
        <Sidebar items={nav} collapsed={collapsed} onToggle={toggle} />

        <AnimatePresence>
          {mobileOpen && (
            <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
              <motion.div
                className="absolute inset-0 bg-black/50 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMobileOpen(false)}
              />
              <motion.aside
                className="absolute inset-y-0 left-0 flex w-72 flex-col gap-4 border-r border-sidebar-border bg-sidebar p-4 shadow-2xl"
                initial={{ x: -300 }}
                animate={{ x: 0 }}
                exit={{ x: -300 }}
                transition={{ type: "spring", stiffness: 260, damping: 30 }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-ui-md font-extrabold">Action Tracker</span>
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    aria-label="Close navigation"
                    className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
                  >
                    <X size={17} aria-hidden />
                  </button>
                </div>
                <NavList items={nav} onNavigate={() => setMobileOpen(false)} />
                <div className="mt-auto">
                  <BranchFooter />
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        <main id="main" tabIndex={-1} className="scroll-area min-w-0 flex-1 overflow-y-auto focus:outline-none">
          <div className="mx-auto w-full max-w-[1680px] px-4 py-6 md:px-8 md:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
