import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockControl } from "../mocks";
import { renderWithProviders } from "../test/utils";
import HowItWorks, { buildFlow } from "./HowItWorks";

describe("How It Works page", () => {
  it("renders the three lanes, all 14 steps, the legend and the Where-it-runs links (mocks)", async () => {
    renderWithProviders(<HowItWorks />);
    expect(screen.getByRole("heading", { name: "How It Works" })).toBeInTheDocument();
    expect(screen.getByTestId("lane-A")).toHaveTextContent("Inner loop");
    expect(screen.getByTestId("lane-B")).toHaveTextContent("Outer loop");
    expect(screen.getByTestId("lane-C")).toHaveTextContent("Release");
    const diagram = screen.getByTestId("flow-diagram");
    expect(diagram.querySelectorAll("[data-node-id]")).toHaveLength(14);
    expect(within(diagram).getByText("Paired DB branch")).toBeInTheDocument();
    expect(within(diagram).getByText("bundle deploy -t prod")).toBeInTheDocument();
    // dots ride the bezier paths
    expect(diagram.querySelectorAll("animateMotion").length).toBeGreaterThan(20);
    expect(within(screen.getByTestId("steps-legend")).getByText("The database follows the code")).toBeInTheDocument();

    const panel = await screen.findByTestId("links-panel");
    const links = within(panel).getAllByRole("link");
    expect(links.length).toBeGreaterThanOrEqual(4);
    for (const a of links) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a.getAttribute("rel")).toContain("noreferrer");
    }
    expect(within(panel).getByText("Lakebase")).toBeInTheDocument();
    expect(within(panel).getByText("Delivery")).toBeInTheDocument();
    expect(screen.getByText("Links open in a new tab and use your own permissions.")).toBeInTheDocument();
    // page shows its data source
    expect(await screen.findByTestId("source-pill")).toHaveTextContent("Lakebase");
  });

  it("highlights 'you are here' at the end of lane B on a preview deployment", async () => {
    renderWithProviders(<HowItWorks />);
    await screen.findByTestId("you-are-here");
    const highlighted = screen.getByTestId("flow-diagram").querySelectorAll('[data-highlight="true"]');
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]).toHaveAttribute("data-node-id", "b-preview");
    expect(highlighted[0]).toHaveTextContent("You are here");
    expect(highlighted[0]).toHaveTextContent("bound to branch pr-12");
    expect(screen.getByTestId("lane-B")).toHaveAttribute("data-active", "true");
  });

  it("maps production → end of lane C and local → lane A", () => {
    const prod = buildFlow({ environment: "production" } as never).nodes.filter((n) => n.highlight);
    expect(prod.map((n) => n.id)).toEqual(["c-cleanup"]);
    const local = buildFlow({ environment: "local", lakebase: { branch: "feat-risk" } } as never);
    expect(local.nodes.filter((n) => n.highlight).map((n) => n.id)).toEqual(["a-branch"]);
    expect(local.lanes.find((l) => l.active)?.id).toBe("A");
    expect(local.nodes.find((n) => n.id === "a-branch")?.subtitle).toContain("feat-risk");
  });

  it("empty: no links → a calm empty state, the diagram still renders", async () => {
    mockControl.empty = true;
    renderWithProviders(<HowItWorks />);
    expect(await screen.findByText("No deep links for this deployment")).toBeInTheDocument();
    expect(screen.getByTestId("flow-diagram")).toBeInTheDocument();
    expect(screen.queryByTestId("links-panel")).not.toBeInTheDocument();
  });

  it("error: /api/links failing shows nothing broken (empty state, no error banner, no crash)", async () => {
    mockControl.fail = ["/api/links"];
    renderWithProviders(<HowItWorks />);
    expect(await screen.findByText("No deep links for this deployment")).toBeInTheDocument();
    expect(screen.queryByTestId("error-banner")).not.toBeInTheDocument();
    expect(screen.getByTestId("flow-diagram")).toBeInTheDocument();
  });
});
