import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { PageHeader, PageTitle } from "../src/components/page-header";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe("PageTitle", () => {
  it("renders a visible h1 at every width (the top bar carries no page title)", () => {
    render(<PageTitle>Holdings</PageTitle>);
    const h1 = screen.getByRole("heading", { level: 1, name: "Holdings" });
    expect(h1.className).not.toContain("sr-only");
  });

  it("merges an optional className without leaving a trailing space", () => {
    render(<PageTitle className="custom-class">Holdings</PageTitle>);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.className).toBe("text-heading font-medium custom-class");
  });
});

describe("PageHeader", () => {
  const wrapIntl = (ui: React.ReactNode) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>
  );

  it("renders a visible h1 and a back link shown at every width", () => {
    render(wrapIntl(<PageHeader title="Investing" backHref="/settings" />));
    const h1 = screen.getByRole("heading", { level: 1, name: "Investing" });
    expect(h1.className).not.toContain("sr-only");
    const back = screen.getByLabelText("Back");
    expect(back).toHaveAttribute("href", "/settings");
    expect(back.className).not.toContain("md:hidden");
  });

  it("titleHidden renders only a screen-reader h1, with no row around it", () => {
    const { container } = render(wrapIntl(<PageHeader title="Holdings" titleHidden />));
    const h1 = screen.getByRole("heading", { level: 1, name: "Holdings" });
    expect(h1).toHaveClass("sr-only");
    expect(h1.parentElement).toBe(container);
  });

  it("titleHidden still draws the row when there is something else in it", () => {
    render(wrapIntl(<PageHeader title="Reports" titleHidden action={<button>Export</button>} />));
    expect(screen.getByRole("heading", { level: 1, name: "Reports" })).toHaveClass("sr-only");
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
  });

  it("renders no back link for a top-level page", () => {
    render(wrapIntl(<PageHeader title="Holdings" />));
    expect(screen.queryByLabelText("Back")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Holdings" })).toBeInTheDocument();
  });

  it("desktopBack={false} keeps the back link on phones only", () => {
    render(wrapIntl(<PageHeader title="Account" backHref="/settings" desktopBack={false} />));
    expect(screen.getByLabelText("Back").className).toContain("md:hidden");
  });

  it("renders subtitle and action, with the wider margin only when they exist", () => {
    const { container, rerender } = render(
      wrapIntl(<PageHeader title="Income" subtitle="Dividends" action={<button>Export</button>} />),
    );
    expect(screen.getByText("Dividends")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
    expect(container.querySelector("div.mb-6")).not.toBeNull();
    rerender(wrapIntl(<PageHeader title="Income" />));
    expect(container.querySelector("div.mb-6")).toBeNull();
    expect(container.querySelector("div.mb-4")).not.toBeNull();
  });
});
