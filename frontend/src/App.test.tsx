import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { lazy } from "react";
import { Bomb } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppShell, Providers } from "./App";
import { NAV, type NavItem } from "./nav";

function Boom(): never {
  throw new Error("kaboom from a page");
}
const BROKEN: NavItem = { path: "/broken", label: "Broken", icon: Bomb, element: lazy(async () => ({ default: Boom })) };

function renderApp(route: string, nav: NavItem[] = NAV) {
  return {
    user: userEvent.setup(),
    ...render(
      <Providers>
        <MemoryRouter initialEntries={[route]}>
          <AppShell nav={nav} />
        </MemoryRouter>
      </Providers>,
    ),
  };
}

describe("App shell", () => {
  it("/ redirects to the first nav entry (How It Works) inside navbar + sidebar", async () => {
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "How It Works" })).toBeInTheDocument();
    const navbar = screen.getByTestId("navbar");
    expect(await within(navbar).findByTestId("env-pill")).toHaveTextContent("PREVIEW · pr-12");
    const sidebar = screen.getByTestId("sidebar");
    expect(within(sidebar).getAllByRole("link").map((a) => a.textContent)).toEqual(["How It Works", "Actions", "Meetings", "Data Branch"]);
  });

  it("a page that throws is contained by its ErrorBoundary — the shell keeps working", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = renderApp("/broken", [...NAV, BROKEN]);
    const fallback = await screen.findByTestId("error-boundary");
    expect(fallback).toHaveTextContent("The Broken page hit an error");
    expect(fallback).toHaveTextContent("kaboom from a page");
    expect(screen.getByTestId("navbar")).toBeInTheDocument();
    await user.click(within(screen.getByTestId("sidebar")).getByRole("link", { name: /Meetings/ }));
    expect(await screen.findByRole("heading", { name: "Meetings" })).toBeInTheDocument();
    expect(screen.queryByTestId("error-boundary")).not.toBeInTheDocument();
    spy.mockRestore();
  });

  it("unknown routes render a friendly not-found state", async () => {
    renderApp("/nope");
    expect(await screen.findByText("Nothing lives at this address")).toBeInTheDocument();
  });

  it("theme toggle switches .dark/.light on <html> and persists to localStorage", async () => {
    const { user } = renderApp("/meetings");
    await screen.findByRole("heading", { name: "Meetings" });
    expect(document.documentElement).toHaveClass("dark");
    await user.click(screen.getByTestId("theme-toggle"));
    expect(document.documentElement).toHaveClass("light");
    expect(document.documentElement).not.toHaveClass("dark");
    expect(localStorage.getItem("at-theme")).toBe("light");
  });

  it("sidebar collapse persists to localStorage", async () => {
    const { user } = renderApp("/meetings");
    const toggle = await screen.findByTestId("sidebar-toggle");
    expect(screen.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "false");
    await user.click(toggle);
    expect(screen.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "true");
    expect(localStorage.getItem("at-sidebar-collapsed")).toBe("1");
  });

  it("mobile drawer opens from the navbar and closes on navigation", async () => {
    const { user } = renderApp("/meetings");
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const dialog = await screen.findByRole("dialog", { name: "Navigation" });
    await user.click(within(dialog).getByRole("link", { name: /Data Branch/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByRole("heading", { name: "Data Branch" })).toBeInTheDocument();
  });
});
