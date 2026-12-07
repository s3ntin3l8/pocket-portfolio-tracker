import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Inbox } from "lucide-react";
import { EmptyState } from "../src/components/empty-state";

describe("EmptyState", () => {
  it("titles with an h3 by default, and a paragraph when compact", () => {
    const { unmount } = render(<EmptyState icon={Inbox} title="Nothing here" />);
    expect(screen.getByRole("heading", { level: 3, name: "Nothing here" })).toBeInTheDocument();
    unmount();
    render(<EmptyState icon={Inbox} title="Nothing here" compact />);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("takes an h2 where it is the page's only content under its h1", () => {
    render(<EmptyState icon={Inbox} title="Only here" headingLevel={2} description="Why" />);
    expect(screen.getByRole("heading", { level: 2, name: "Only here" })).toBeInTheDocument();
    expect(screen.getByText("Why")).toBeInTheDocument();
  });
});
