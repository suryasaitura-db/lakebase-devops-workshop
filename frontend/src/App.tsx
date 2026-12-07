import { AnimatePresence, motion } from "framer-motion";
import { Compass } from "lucide-react";
import { Suspense, type ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import CapabilityGate from "./components/CapabilityGate";
import ErrorBoundary from "./components/ErrorBoundary";
import Layout from "./components/Layout";
import { EmptyState, LoadingBlock, Skeleton } from "./components/ui";
import { MetaProvider } from "./lib/meta";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import { NAV, type NavItem } from "./nav";

function PageSkeleton() {
  return (
    <div className="space-y-5" data-testid="page-skeleton">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <LoadingBlock rows={5} label="Loading page" />
    </div>
  );
}

/** One page = its own ErrorBoundary + optional capability gate + lazy Suspense. */
export function PageFrame({ item }: { item: NavItem }) {
  const Page = item.element;
  return (
    <ErrorBoundary name={item.label} resetKey={item.path}>
      <CapabilityGate capability={item.capability} label={item.label}>
        <Suspense fallback={<PageSkeleton />}>
          <Page />
        </Suspense>
      </CapabilityGate>
    </ErrorBoundary>
  );
}

function NotFound() {
  return (
    <EmptyState
      icon={<Compass size={20} aria-hidden />}
      title="Nothing lives at this address"
      hint="The page may belong to a feature that isn't deployed on this branch."
      action={
        <Link to="/" className="text-ui-sm font-semibold text-primary underline-offset-4 hover:underline">
          Back to How It Works
        </Link>
      }
    />
  );
}

/** Routes generated from the nav array, with an animated cross-fade between pages. */
export function AppRoutes({ nav = NAV }: { nav?: NavItem[] }) {
  const location = useLocation();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.3, ease: "easeOut" }}
      >
        <Routes location={location}>
          <Route path="/" element={<Navigate to={nav[0]?.path ?? "/actions"} replace />} />
          {nav.map((item) => (
            <Route key={item.path} path={item.path} element={<PageFrame item={item} />} />
          ))}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
}

/** Shell + routes, without providers/router (tests wrap it in a MemoryRouter). */
export function AppShell({ nav = NAV }: { nav?: NavItem[] }) {
  return (
    <Layout nav={nav}>
      <AppRoutes nav={nav} />
    </Layout>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <MetaProvider>{children}</MetaProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary fullScreen>
      <Providers>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </Providers>
    </ErrorBoundary>
  );
}
