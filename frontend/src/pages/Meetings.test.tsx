import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { mockControl } from "../mocks";
import { LocationProbe, renderWithProviders } from "../test/utils";
import Meetings from "./Meetings";

function renderMeetings() {
  return renderWithProviders(
    <Routes>
      <Route path="/meetings" element={<Meetings />} />
      <Route path="/actions" element={<LocationProbe />} />
    </Routes>,
    { route: "/meetings" },
  );
}

describe("Meetings page", () => {
  it("renders ~10 meeting cards with action/open counts and its source pill (mocks)", async () => {
    renderMeetings();
    const cards = await screen.findAllByTestId("meeting-card");
    expect(cards).toHaveLength(10);
    expect(within(cards[0]).getByText("actions")).toBeInTheDocument();
    expect(within(cards[0]).getByText("open")).toBeInTheDocument();
    expect(screen.getByTestId("source-pill")).toHaveTextContent("Lakebase");
  });

  it("clicking a meeting navigates to Actions filtered by meeting_id", async () => {
    const { user } = renderMeetings();
    const cards = await screen.findAllByTestId("meeting-card");
    await user.click(cards[0]);
    expect(await screen.findByTestId("location")).toHaveTextContent("/actions?meeting_id=10");
  });

  it("creates a meeting through the form and shows it", async () => {
    const { user } = renderMeetings();
    await screen.findAllByTestId("meeting-card");
    await user.click(screen.getByTestId("new-meeting-toggle"));
    await user.type(screen.getByLabelText("Title"), "Workshop retro");
    fireEvent.change(screen.getByLabelText("Held on"), { target: { value: "2099-01-01" } });
    await user.type(screen.getByLabelText("Organizer"), "Kwame Mensah");
    await user.click(screen.getByRole("button", { name: /Create meeting/ }));
    expect(await screen.findByText("Meeting created")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId("meeting-card")).toHaveLength(11));
    expect(screen.getAllByTestId("meeting-card")[0]).toHaveTextContent("Workshop retro");
  });

  it("a failing write is shown, never swallowed", async () => {
    mockControl.failWrites = true;
    const { user } = renderMeetings();
    await screen.findAllByTestId("meeting-card");
    await user.click(screen.getByTestId("new-meeting-toggle"));
    await user.type(screen.getByLabelText("Title"), "Will fail");
    await user.type(screen.getByLabelText("Organizer"), "Dana Lee");
    await user.click(screen.getByRole("button", { name: /Create meeting/ }));
    expect(await screen.findByTestId("toast-error")).toHaveTextContent("Couldn't create the meeting");
    expect(screen.getByTestId("form-error")).toHaveTextContent("writes are paused");
  });

  it("empty: shows an empty state with a call to action", async () => {
    mockControl.empty = true;
    renderMeetings();
    expect(await screen.findByTestId("empty-state")).toHaveTextContent("No meetings yet");
    expect(screen.queryByTestId("meeting-card")).not.toBeInTheDocument();
  });

  it("error: shows the ErrorBanner with a working retry", async () => {
    mockControl.fail = ["/api/meetings"];
    const { user } = renderMeetings();
    const banner = await screen.findByTestId("error-banner");
    expect(banner).toHaveTextContent("Couldn't load meetings");
    expect(banner).toHaveTextContent("HTTP 503");
    mockControl.fail = [];
    await user.click(within(banner).getByRole("button", { name: /Retry/ }));
    expect(await screen.findAllByTestId("meeting-card")).toHaveLength(10);
    expect(screen.queryByTestId("error-banner")).not.toBeInTheDocument();
  });
});
