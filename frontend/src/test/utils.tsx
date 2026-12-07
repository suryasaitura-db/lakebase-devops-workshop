import { render, type RenderOptions } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { Providers } from "../App";

/** Render inside the real providers (theme, toasts, meta) + a MemoryRouter at `route`. */
export function renderWithProviders(ui: ReactElement, { route = "/", ...opts }: { route?: string } & Omit<RenderOptions, "wrapper"> = {}) {
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <Providers>
        <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
      </Providers>
    );
  }
  return { user: userEvent.setup(), ...render(ui, { wrapper: Wrapper, ...opts }) };
}

/** Prints the current location so navigation can be asserted. */
export function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location">{loc.pathname + loc.search}</div>;
}
