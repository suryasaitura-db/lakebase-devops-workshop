import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockControl } from "../mocks";
import { renderWithProviders } from "../test/utils";
import { EnvironmentPill, environmentLabel } from "./EnvironmentPill";
import Navbar from "./Navbar";

describe("EnvironmentPill", () => {
  it("shows PRODUCTION in the success (green) tone", () => {
    render(<EnvironmentPill meta={{ environment: "production", preview_id: null }} />);
    const pill = screen.getByTestId("env-pill");
    expect(pill).toHaveTextContent("PRODUCTION");
    expect(pill).toHaveAttribute("data-env", "production");
    expect(pill.className).toContain("text-success");
    expect(pill).not.toHaveTextContent("PREVIEW");
  });

  it("shows PREVIEW · <preview_id> in the warning (amber) tone", () => {
    render(<EnvironmentPill meta={{ environment: "preview", preview_id: "pr-12" }} />);
    const pill = screen.getByTestId("env-pill");
    expect(pill).toHaveTextContent("PREVIEW · pr-12");
    expect(pill).toHaveAttribute("data-env", "preview");
    expect(pill.className).toContain("text-warning");
  });

  it("shows LOCAL in the info (blue) tone and labels are stable", () => {
    render(<EnvironmentPill meta={{ environment: "local", preview_id: null }} />);
    expect(screen.getByTestId("env-pill")).toHaveTextContent("LOCAL");
    expect(screen.getByTestId("env-pill").className).toContain("text-info");
    expect(environmentLabel("preview", "feat-risk-board")).toBe("PREVIEW · feat-risk-board");
    expect(environmentLabel("preview", null)).toBe("PREVIEW");
  });

  it("navbar: production meta → PRODUCTION pill + branch chip bound to production", async () => {
    mockControl.meta = {
      environment: "production",
      preview_id: null,
      lakebase: { project: "lbdw-action-tracker", branch: "production", endpoint: "projects/lbdw-action-tracker/branches/production/endpoints/primary", database: "databricks_postgres" },
    };
    renderWithProviders(<Navbar onMenu={() => {}} />);
    const pill = await screen.findByTestId("env-pill");
    expect(pill).toHaveTextContent("PRODUCTION");
    expect(screen.getByTestId("branch-chip")).toHaveTextContent("branch: production");
    expect(screen.getByTestId("source-pill")).toHaveTextContent("Lakebase");
    expect(screen.getByTestId("version")).toHaveTextContent("v1.0.0");
  });

  it("navbar: preview meta → PREVIEW · pr-12 pill + branch chip pr-12; synthetic source shows reason", async () => {
    mockControl.source = "synthetic";
    mockControl.sourceReason = "Lakebase endpoint is suspended";
    renderWithProviders(<Navbar onMenu={() => {}} />);
    const pill = await screen.findByTestId("env-pill");
    expect(pill).toHaveTextContent("PREVIEW · pr-12");
    expect(screen.getByTestId("branch-chip")).toHaveTextContent("branch: pr-12");
    const source = screen.getByTestId("source-pill");
    expect(source).toHaveAttribute("data-source", "synthetic");
    expect(source).toHaveTextContent("Synthetic");
    expect(source).toHaveAccessibleName(/Lakebase endpoint is suspended/);
    expect(within(source.parentElement!).getByRole("tooltip")).toHaveTextContent("Lakebase endpoint is suspended");
  });

  it("navbar: meta failure shows a retryable 'Environment unknown' instead of crashing", async () => {
    mockControl.fail = ["/api/meta"];
    renderWithProviders(<Navbar onMenu={() => {}} />);
    expect(await screen.findByText(/Environment unknown/)).toBeInTheDocument();
    expect(screen.queryByTestId("env-pill")).not.toBeInTheDocument();
  });
});
