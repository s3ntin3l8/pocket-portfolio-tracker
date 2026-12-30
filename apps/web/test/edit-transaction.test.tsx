import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const push = vi.fn();
const refresh = vi.fn();
const search = vi.hoisted(() => ({ params: new URLSearchParams() }));

vi.mock("next/navigation", () => ({ useSearchParams: () => search.params }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock("@/lib/api", () => ({ useApiClient: () => ({}) }));
// The form has its own tests; here it only has to report a successful save.
vi.mock("@/components/add-transaction-form", () => ({
  AddTransactionForm: ({ onSuccess }: { onSuccess: () => void }) => (
    <button onClick={onSuccess}>save</button>
  ),
}));

import type { AddTransactionInitial } from "../src/components/add-transaction-form";
import { EditTransaction } from "../src/components/edit-transaction";

describe("EditTransaction", () => {
  beforeEach(() => {
    push.mockClear();
    refresh.mockClear();
  });

  it.each([
    ["scope=h%3AX", "/transactions?scope=h%3AX"],
    ["", "/transactions"],
  ])("returns to the list after a save (query '%s')", (query, path) => {
    search.params = new URLSearchParams(query);
    render(<EditTransaction portfolioId="p-1" txId="tx-1" initial={{} as AddTransactionInitial} />);
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(push).toHaveBeenCalledWith(path);
    expect(refresh).toHaveBeenCalled();
  });
});
