import { screen, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { PageFrame } from "./App";
import { NavList } from "./components/Sidebar";
import { mockControl } from "./mocks";
import { NAV, type NavItem, visibleNav } from "./nav";
import { renderWithProviders } from "./test/utils";

// The workshop's agent adds exactly this kind of entry for the Risk tab.
// The real Risk entry (feature/risk-board) replaces the stand-in this file used before it existed.
const RISK: NavItem = NAV.find((n) => n.path === "/risk")!;
const ITEMS = NAV;

describe("navigation (data-driven from NAV)", () => {
  it("sidebar order: How It Works first; Risk is the only capability-gated tab", () => {
    expect(NAV.map((n) => n.label)).toEqual(["How It Works", "Actions", "Meetings", "Risk", "Data Branch"]);
    expect(NAV.filter((n) => n.capability).map((n) => [n.label, n.capability])).toEqual([["Risk", "risk_board"]]);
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
    // the real Risk page (lazy chunk) renders its KPI tiles from the mock risk report
    expect(await screen.findAllByTestId("risk-kpi", {}, { timeout: 4000 })).toHaveLength(4);
    expect(screen.queryByTestId("capability-missing")).not.toBeInTheDocument();
  });
});
