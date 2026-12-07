import { screen, within } from "@testing-library/react";
import { lazy } from "react";
import { ShieldAlert } from "lucide-react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { PageFrame } from "./App";
import { NavList } from "./components/Sidebar";
import { mockControl } from "./mocks";
import { NAV, type NavItem, visibleNav } from "./nav";
import { renderWithProviders } from "./test/utils";

// The workshop's agent adds exactly this kind of entry for the Risk tab.
const RISK: NavItem = {
  path: "/risk",
  label: "Risk",
  icon: ShieldAlert,
  element: lazy(async () => ({ default: () => <div data-testid="risk-page">Risk board</div> })),
  capability: "risk_board",
};
const ITEMS = [...NAV, RISK];

describe("navigation (data-driven from NAV)", () => {
  it("v1 sidebar order: How It Works first, then Actions, Meetings, Data Branch", () => {
    expect(NAV.map((n) => n.label)).toEqual(["How It Works", "Actions", "Meetings", "Data Branch"]);
    expect(NAV.every((n) => !n.capability)).toBe(true);
  });

  it("visibleNav hides a capability-gated entry unless the capability is exactly true", () => {
    expect(visibleNav(ITEMS, { risk_board: false }).map((n) => n.label)).not.toContain("Risk");
    expect(visibleNav(ITEMS, {}).map((n) => n.label)).not.toContain("Risk");
    expect(visibleNav(ITEMS, undefined).map((n) => n.label)).not.toContain("Risk");
    expect(visibleNav(ITEMS, { risk_board: true }).map((n) => n.label)).toContain("Risk");
  });

  it("sidebar hides the gated tab when meta.capabilities.risk_board is false", async () => {
    mockControl.meta = { capabilities: { risk_board: false } };
    renderWithProviders(<NavList items={ITEMS} />);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: /Actions/ })).toBeInTheDocument();
    // meta is loaded once the env-dependent list settles; the gated link must never appear
    await screen.findByRole("link", { name: /Data Branch/ });
    expect(within(nav).queryByRole("link", { name: /Risk/ })).not.toBeInTheDocument();
  });

  it("sidebar shows the gated tab when meta.capabilities.risk_board is true", async () => {
    mockControl.meta = { capabilities: { risk_board: true } };
    renderWithProviders(<NavList items={ITEMS} />);
    expect(await screen.findByRole("link", { name: /Risk/ })).toHaveAttribute("href", "/risk");
  });

  it("the gated route renders the 'needs a newer schema' card when the capability is false", async () => {
    mockControl.meta = { capabilities: { risk_board: false } };
    renderWithProviders(
      <Routes>
        <Route path="/risk" element={<PageFrame item={RISK} />} />
      </Routes>,
      { route: "/risk" },
    );
    const card = await screen.findByTestId("capability-missing");
    expect(card).toHaveTextContent("This feature needs a newer schema on this branch");
    expect(card).toHaveTextContent("risk_board");
    expect(within(card).getByTestId("branch-chip")).toHaveTextContent("pr-12");
    expect(screen.queryByTestId("risk-page")).not.toBeInTheDocument();
  });

  it("the gated route renders the page when the capability is true", async () => {
    mockControl.meta = { capabilities: { risk_board: true } };
    renderWithProviders(
      <Routes>
        <Route path="/risk" element={<PageFrame item={RISK} />} />
      </Routes>,
      { route: "/risk" },
    );
    expect(await screen.findByTestId("risk-page")).toHaveTextContent("Risk board");
    expect(screen.queryByTestId("capability-missing")).not.toBeInTheDocument();
  });
});
