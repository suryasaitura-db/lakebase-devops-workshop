import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockControl } from "../mocks";
import { renderWithProviders } from "../test/utils";
import DataBranch from "./DataBranch";

describe("Data Branch page", () => {
  it("renders the preview branch hero, provenance, migrations, schema diff, tables and releases (mocks)", async () => {
    renderWithProviders(<DataBranch />, { route: "/branch" });
    const hero = await screen.findByTestId("branch-hero");
    expect(hero).toHaveTextContent("This app is running on branch");
    expect(within(hero).getByTestId("branch-id")).toHaveTextContent("pr-12");
    expect(hero).toHaveTextContent("production"); // parent
    expect(within(hero).getByTestId("expires-label").textContent).toMatch(/^expires in \dh( \d+m)?$/);
    expect(within(hero).getByTestId("lookup-source")).toHaveTextContent("Live from the Lakebase API");

    const prov = screen.getByTestId("provenance");
    expect(prov).toHaveTextContent("feature/due-dates");
    expect(prov).toHaveTextContent("#12");
    expect(within(prov).getByRole("link")).toHaveAttribute("target", "_blank");

    expect(screen.getByTestId("schema-version")).toHaveTextContent("V004");
    const migrations = screen.getAllByTestId("migration");
    expect(migrations).toHaveLength(4);
    const fresh = migrations.filter((m) => m.getAttribute("data-new") === "true");
    expect(fresh).toHaveLength(2);
    for (const m of fresh) expect(m).toHaveTextContent("new on this branch");

    const diff = screen.getByTestId("schema-diff");
    expect(diff).toHaveTextContent("action_item.due_date");
    expect(diff).toHaveTextContent("v_owner_risk");
    expect(diff).toHaveTextContent("idx_action_item_owner_due");

    // changed tables are expanded and their new columns are highlighted
    const added = screen.getAllByTestId("column-row").filter((r) => r.getAttribute("data-added") === "true");
    expect(added.map((r) => r.querySelector("td")?.textContent)).toEqual(expect.arrayContaining(["due_date", "priority"]));

    const releases = await screen.findAllByTestId("release");
    expect(releases[0]).toHaveTextContent("Release #2");
    expect(releases[1]).toHaveTextContent("Release #1");
    expect(screen.getAllByTestId("source-pill").length).toBeGreaterThanOrEqual(2);
  });

  it("expands a collapsed table on click (accordion)", async () => {
    const { user } = renderWithProviders(<DataBranch />, { route: "/branch" });
    const items = await screen.findAllByTestId("table-item");
    const meeting = items.find((i) => i.textContent?.includes("meeting") && !i.textContent?.includes("action_item"))!;
    const toggle = within(meeting).getAllByRole("button")[0];
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(meeting).getByRole("table", { name: "Columns of meeting" })).toBeInTheDocument();
  });

  it("production: schema_diff null hides the diff section; protected/default badges; no expiry", async () => {
    mockControl.branch = {
      branch: {
        name: "projects/lbdw-action-tracker/branches/production",
        branch_id: "production",
        parent: null,
        forked_at: null,
        create_time: "2026-12-01T10:00:00Z",
        expire_time: null,
        is_protected: true,
        is_default: true,
        state: "READY",
        lookup: "stamp",
      },
      schema_diff: null,
    };
    renderWithProviders(<DataBranch />, { route: "/branch" });
    const hero = await screen.findByTestId("branch-hero");
    expect(within(hero).getByTestId("branch-id")).toHaveTextContent("production");
    expect(hero).toHaveTextContent("protected");
    expect(hero).toHaveTextContent("default");
    expect(hero).toHaveTextContent("root branch");
    expect(within(hero).getByTestId("expires-label")).toHaveTextContent("no expiry");
    expect(within(hero).getByTestId("lookup-source")).toHaveTextContent("From the deploy stamp");
    expect(screen.queryByTestId("schema-diff")).not.toBeInTheDocument();
  });

  it("empty: no migrations, tables, provenance or releases → empty states, no crash", async () => {
    mockControl.empty = true;
    renderWithProviders(<DataBranch />, { route: "/branch" });
    await screen.findByTestId("branch-hero");
    expect(screen.getByText("No migrations recorded")).toBeInTheDocument();
    expect(screen.getByText("No tables found")).toBeInTheDocument();
    expect(screen.getByText("No provenance stamp")).toBeInTheDocument();
    expect(await screen.findByText("No releases yet")).toBeInTheDocument();
    expect(screen.queryByTestId("schema-diff")).not.toBeInTheDocument();
  });

  it("error: /api/branch failing shows the ErrorBanner; releases still load", async () => {
    mockControl.fail = ["/api/branch"];
    renderWithProviders(<DataBranch />, { route: "/branch" });
    const banner = await screen.findByTestId("error-banner");
    expect(banner).toHaveTextContent("Couldn't read the branch this app is bound to");
    expect(within(banner).getByRole("button", { name: /Retry/ })).toBeInTheDocument();
    expect(await screen.findAllByTestId("release")).toHaveLength(2);
  });
});
