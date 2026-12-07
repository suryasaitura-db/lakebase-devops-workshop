import { DatabaseZap } from "lucide-react";
import type { ReactNode } from "react";
import { hasCapability, useMeta } from "../lib/meta";
import { BranchChip } from "./EnvironmentPill";
import { Card, LoadingBlock } from "./ui";

// Routes whose nav entry declares a `capability` render through this gate. When the schema for the
// feature is not on the branch the app is bound to, the user gets a friendly explanation, not a 500.

export default function CapabilityGate({
  capability,
  label,
  children,
}: {
  capability?: string;
  label: string;
  children: ReactNode;
}) {
  const { meta, loading } = useMeta();
  if (!capability) return <>{children}</>;
  if (loading && !meta) return <LoadingBlock rows={3} label="Checking this branch's schema" />;
  if (hasCapability(meta, capability)) return <>{children}</>;
  return (
    <Card className="mx-auto mt-6 max-w-2xl p-8 text-center" data-testid="capability-missing">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-teal/12 text-teal">
        <DatabaseZap size={26} aria-hidden />
      </div>
      <h2 className="mt-4 text-ui-xl font-bold">This feature needs a newer schema on this branch</h2>
      <p className="mx-auto mt-2 max-w-lg text-ui-md text-muted-foreground">
        The <strong className="text-foreground">{label}</strong> tab needs the{" "}
        <code className="rounded bg-muted px-1 font-mono text-ui-sm">{capability}</code> schema, and the database
        branch this app is bound to doesn't have it yet. Deploy a branch where the migration has run — the tab
        appears automatically.
      </p>
      {meta?.lakebase?.branch && (
        <div className="mt-4 flex justify-center">
          <BranchChip branch={meta.lakebase.branch} />
        </div>
      )}
    </Card>
  );
}
