import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import LoginPage from "@/app/login/page";
import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
  usePathname: () => "/",
}));

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>{ui}</AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe("EduSphere Frontend UI", () => {
  it("renders the editorial Home page and routes certificate verification", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ items: [], pagination: { total: 4 } }),
      }))
    );

    renderWithProviders(<HomePage />);
    expect(
      screen.getByText(/Serious learning,/i)
    ).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/EDU-2026-ORION01/i);
    fireEvent.change(input, { target: { value: "EDU-2026-ORION01" } });
    fireEvent.submit(input.closest("form")!);
    expect(pushMock).toHaveBeenCalledWith("/verify/EDU-2026-ORION01");
  });

  it("renders real Sign In form without demo bypass buttons and validates email", async () => {
    renderWithProviders(<LoginPage />);
    expect(screen.queryByText(/demo/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "not-an-email" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/valid email/i);
  });
});
