import { createContext, useContext, type ReactNode } from "react";
import { getMeta, type Meta } from "../api";
import { useAsync } from "./useAsync";

// /api/meta drives the environment pill, the branch chip, the source pill and which tabs exist.
// It is fetched once for the whole app; pages read it through useMeta().

interface MetaCtx {
  meta: Meta | undefined;
  loading: boolean;
  error: unknown;
  reload: () => void;
}

const Ctx = createContext<MetaCtx>({ meta: undefined, loading: true, error: null, reload: () => {} });

export function MetaProvider({ children }: { children: ReactNode }) {
  const { data, loading, error, reload } = useAsync(getMeta, []);
  return <Ctx.Provider value={{ meta: data, loading, error, reload }}>{children}</Ctx.Provider>;
}

export function useMeta(): MetaCtx {
  return useContext(Ctx);
}

/** True only when the capability is explicitly enabled on this branch. */
export function hasCapability(meta: Meta | undefined, capability: string | undefined): boolean {
  if (!capability) return true;
  return meta?.capabilities?.[capability] === true;
}
