import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { HoldingsMapSkeleton } from "../src/components/holdings-map/map-skeleton";

// The loading page reads the scope from the request (header / cookie); jsdom has neither.
const scopeRef = vi.hoisted(() => ({ current: { kind: "all" } as { kind: string; id?: string } }));
vi.mock("@/lib/server-api/_shared", () => ({
  getScopeSelection: async () => scopeRef.current,
}));

const { default: Loading } = await import("../src/app/[locale]/(app)/holdings/loading");

// React reports invalid nesting (`<div> cannot be a descendant of <p>`, the old
// validateDOMNesting warning) through console.error; on the server-rendered skeleton it becomes a
// hydration error. Fail on any such report. React logs each tag pair once per module instance,
// so the `p div` query is the deterministic check and the console filter the faithful one; the
// guard test stays last so it is the first to emit the pair when the skeletons are valid.
let errors: string[];
beforeEach(() => {
  errors = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
});
afterEach(() => vi.restoreAllMocks());

const nestingErrors = () =>
  errors.filter((e) =>
    /cannot be a descendant of|cannot contain a nested|validateDOMNesting/.test(e),
  );

describe("holdings loading skeletons: valid DOM nesting", () => {
  it.each([{ kind: "all" }, { kind: "holder", id: "h1" }, { kind: "portfolio", id: "p1" }])(
    "renders the holdings loading page for scope $kind without a nesting error",
    async (scope) => {
      scopeRef.current = scope;
      const { container } = render(await Loading());
      expect(container.querySelector("p div")).toBeNull();
      expect(nestingErrors()).toEqual([]);
    },
  );

  it.each([
    { slim: false, grouped: true },
    { slim: true, grouped: false },
  ])("renders the map skeleton (slim $slim) without a nesting error", (props) => {
    const { container } = render(<HoldingsMapSkeleton {...props} />);
    expect(container.querySelector("p div")).toBeNull();
    expect(nestingErrors()).toEqual([]);
  });

  it("would catch the old <p> wrapper", () => {
    // Guards the guard: the same markup the skeletons used to render must trip the filter.
    render(
      <p>
        <div />
      </p>,
    );
    expect(nestingErrors().length).toBeGreaterThan(0);
  });
});
