import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CircleCheck, TriangleExclamationPoint, X } from "lucide-react";

// Visible, dismissable notifications for write results. Errors stay up longer and are announced
// assertively — a failed write is never silent.

export type ToastKind = "success" | "error";
export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  detail?: string;
}

interface ToastCtx {
  push: (t: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

const Ctx = createContext<ToastCtx>({ push: () => {}, dismiss: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (t: Omit<Toast, "id">) => {
      const id = nextId.current++;
      setToasts((ts) => [...ts.slice(-3), { ...t, id }]);
      window.setTimeout(() => dismiss(id), t.kind === "error" ? 9000 : 3500);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              role={t.kind === "error" ? "alert" : "status"}
              data-testid={`toast-${t.kind}`}
              className={`pointer-events-auto flex items-start gap-3 rounded-lg border bg-popover p-3 shadow-xl ${
                t.kind === "error" ? "border-destructive/50" : "border-success/40"
              }`}
            >
              {t.kind === "error" ? (
                <TriangleExclamationPoint size={18} className="mt-0.5 shrink-0 text-destructive" aria-hidden />
              ) : (
                <CircleCheck size={18} className="mt-0.5 shrink-0 text-success" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-ui-base font-semibold">{t.title}</div>
                {t.detail && <div className="mt-0.5 break-words text-ui-sm text-muted-foreground">{t.detail}</div>}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                aria-label="Dismiss notification"
              >
                <X size={15} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastCtx {
  return useContext(Ctx);
}
