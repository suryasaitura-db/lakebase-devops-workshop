import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockControl } from "../mocks";
import { renderWithProviders } from "../test/utils";
import Actions from "./Actions";

describe("Actions page", () => {
  it("renders KPI tiles, the owner chart and the actions table from mocks", async () => {
    renderWithProviders(<Actions />, { route: "/actions" });
    const tiles = await screen.findByTestId("kpi-tiles");
    for (const s of ["open", "in_progress", "blocked", "done"]) expect(within(tiles).getByTestId(`kpi-${s}`)).toBeInTheDocument();
    expect(screen.getByTestId("owner-chart")).toHaveTextContent("Actions by owner");
    const rows = await screen.findAllByTestId("action-row");
    expect(rows).toHaveLength(60);
    // the KPI counts add up to the table
    const sum = ["open", "in_progress", "blocked", "done"]
      .map((s) => Number(within(screen.getByTestId(`kpi-${s}`)).getByText(/^\d+$/).textContent))
      .reduce((a, b) => a + b, 0);
    expect(sum).toBe(60);
    expect(screen.getAllByTestId("source-pill")[0]).toHaveTextContent("Lakebase");
    // owner dropdown has the 6 owners
    const owner = screen.getByLabelText("Owner") as HTMLSelectElement;
    expect(owner.options.length).toBe(7);
  });

  it("filters by status and by the meeting_id from the URL", async () => {
    const { user } = renderWithProviders(<Actions />, { route: "/actions?meeting_id=10" });
    const rows = await screen.findAllByTestId("action-row");
    expect(rows).toHaveLength(9);
    for (const r of rows) expect(r).toHaveTextContent("Lakebase migration kickoff");
    await user.selectOptions(screen.getByLabelText("Status"), "done");
    await waitFor(() => {
      for (const r of screen.queryAllByTestId("action-row")) expect(within(r).getByTestId("status-badge")).toHaveTextContent("Done");
    });
  });

  it("inline status change PATCHes and updates the row", async () => {
    const { user } = renderWithProviders(<Actions />, { route: "/actions" });
    const rows = await screen.findAllByTestId("action-row");
    const select = within(rows[0]).getByRole("combobox") as HTMLSelectElement;
    const next = select.value === "blocked" ? "done" : "blocked";
    await user.selectOptions(select, next);
    await waitFor(() => expect(within(screen.getAllByTestId("action-row")[0]).getByTestId("status-badge")).toHaveTextContent(next === "done" ? "Done" : "Blocked"));
    expect(await screen.findByTestId("toast-success")).toBeInTheDocument();
  });

  it("a failing PATCH shows an error toast and keeps the old status", async () => {
    mockControl.failWrites = true;
    const { user } = renderWithProviders(<Actions />, { route: "/actions" });
    const rows = await screen.findAllByTestId("action-row");
    const select = within(rows[0]).getByRole("combobox") as HTMLSelectElement;
    const before = select.value;
    await user.selectOptions(select, before === "done" ? "open" : "done");
    const toast = await screen.findByTestId("toast-error");
    expect(toast).toHaveTextContent("Couldn't change the status");
    expect(toast).toHaveTextContent("writes are paused");
    expect((within(screen.getAllByTestId("action-row")[0]).getByRole("combobox") as HTMLSelectElement).value).toBe(before);
  });

  it("creates an action from the New action form", async () => {
    const { user } = renderWithProviders(<Actions />, { route: "/actions" });
    await screen.findAllByTestId("action-row");
    await user.click(screen.getByTestId("new-action-toggle"));
    const form = await screen.findByTestId("new-action-form");
    await user.type(within(form).getByLabelText("Title"), "Book the branching demo");
    await user.type(within(form).getByLabelText("Owner"), "Dana Lee");
    await user.click(within(form).getByRole("button", { name: /Create action/ }));
    expect(await screen.findByText("Action created")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId("action-row")).toHaveLength(61));
    expect(screen.getByText("Book the branching demo")).toBeInTheDocument();
  });

  it("form validation errors are visible", async () => {
    const { user } = renderWithProviders(<Actions />, { route: "/actions" });
    await screen.findAllByTestId("action-row");
    await user.click(screen.getByTestId("new-action-toggle"));
    const form = await screen.findByTestId("new-action-form");
    await user.click(within(form).getByRole("button", { name: /Create action/ }));
    expect(await screen.findByTestId("form-error")).toHaveTextContent("Give the action a title");
  });

  it("empty: shows the empty state (no rows, zero KPIs)", async () => {
    mockControl.empty = true;
    renderWithProviders(<Actions />, { route: "/actions" });
    expect(await screen.findByText("No actions yet")).toBeInTheDocument();
    expect(screen.queryByTestId("action-row")).not.toBeInTheDocument();
    expect(within(await screen.findByTestId("kpi-open")).getByText("0")).toBeInTheDocument();
  });

  it("error: shows ErrorBanners with retry instead of a blank page", async () => {
    mockControl.fail = ["/api/actions", "/api/summary"];
    const { user } = renderWithProviders(<Actions />, { route: "/actions" });
    await waitFor(() => expect(screen.getAllByTestId("error-banner")).toHaveLength(2));
    expect(screen.getByText("Couldn't load actions")).toBeInTheDocument();
    mockControl.fail = [];
    const banner = screen.getByText("Couldn't load actions").closest("[data-testid=error-banner]") as HTMLElement;
    await user.click(within(banner).getByRole("button", { name: /Retry/ }));
    expect(await screen.findAllByTestId("action-row")).toHaveLength(60);
  });

  it("synthetic source: labeled amber pill + a visible 'writes paused' hint", async () => {
    mockControl.source = "synthetic";
    mockControl.sourceReason = "Lakebase unreachable";
    renderWithProviders(<Actions />, { route: "/actions" });
    await screen.findAllByTestId("action-row");
    expect(screen.getAllByTestId("source-pill")[0]).toHaveAttribute("data-source", "synthetic");
    expect(screen.getByText(/synthetic fallback data/)).toBeInTheDocument();
  });
});
