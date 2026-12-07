import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { mockControl } from "../mocks";
import { renderWithProviders } from "../test/utils";
import Risk from "./Risk";

function renderRisk() {
  return renderWithProviders(
    <Routes>
      <Route path="/risk" element={<Risk />} />
    </Routes>,
    { route: "/risk" },
  );
}

describe("Risk page (feature/risk-board)", () => {
  it("renders KPIs, the owner chart and the overdue table from the risk report", async () => {
    renderRisk();
    expect(await screen.findAllByTestId("risk-kpi")).toHaveLength(4);
    expect(screen.getByRole("img", { name: /risk score/ })).toBeInTheDocument();
    const rows = (await screen.findByTestId("overdue-table")).querySelectorAll("tbody tr");
    expect(rows.length).toBeGreaterThan(0);
    expect(screen.getByTestId("source-pill")).toHaveTextContent("Lakebase");
  });

  it("explains instead of failing on a branch without the V003 schema", async () => {
    mockControl.empty = true;
    renderRisk();
    expect(await screen.findByText(/No actions yet/)).toBeInTheDocument();
  });

  it("shows a retryable error banner when the endpoint fails", async () => {
    mockControl.fail = ["/api/risk"];
    renderRisk();
    expect(await screen.findByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});
