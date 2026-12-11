import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError, type AdminUser } from "@portfolio/api-client";
import { makeToast, renderIntl, WithFmt } from "./admin-test-utils";

const toast = vi.hoisted(() => ({ current: null as null | ReturnType<typeof makeToast> }));
vi.mock("@/components/ui/save-toast", async (orig) => ({
  ...(await orig<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => toast.current,
}));

import {
  UsersSection,
  usersSummary,
  type AdminUsersClient,
} from "../src/components/admin/users-section";

function user(over: Partial<AdminUser> & Pick<AdminUser, "id" | "email">): AdminUser {
  return {
    name: null,
    createdAt: "2026-03-14T10:00:00Z",
    onboardingCompletedAt: "2026-03-14T10:05:00Z",
    portfolioCount: 1,
    transactionCount: 0,
    documentCount: 0,
    storageBytes: 0,
    tokenCount: 0,
    isAdmin: false,
    localLogin: false,
    ...over,
  };
}

const USERS: AdminUser[] = [
  user({
    id: "me",
    email: "investor@example.com",
    name: "Sample Investor",
    storageBytes: 1024 ** 3,
    tokenCount: 2,
  }),
  user({
    id: "u2",
    email: "partner@example.com",
    createdAt: "2026-09-19T10:00:00Z",
    localLogin: true,
    onboardingCompletedAt: null,
    tokenCount: 1,
  }),
  user({
    id: "u3",
    email: "admin2@example.com",
    createdAt: "2026-12-02T10:00:00Z",
    localLogin: true,
    isAdmin: true,
  }),
];

function makeClient(over: Partial<AdminUsersClient> = {}): AdminUsersClient {
  return {
    getAdminUsers: vi.fn(async () => USERS),
    adminRevokeUserTokens: vi.fn(async () => ({ revoked: 1 })),
    adminResetUserOnboarding: vi.fn(async () => ({ reset: true })),
    adminDeleteUser: vi.fn(async () => ({ deleted: true })),
    adminCreateUser: vi.fn(async () => ({
      id: "new",
      email: "new@example.com",
      isAdmin: false,
      tempPassword: "pw_temporary", // pragma: allowlist secret
    })),
    adminSetUserPassword: vi.fn(async () => ({
      id: "u2",
      email: "partner@example.com",
      tempPassword: "pw_reset", // pragma: allowlist secret
    })),
    adminSetUserAdmin: vi.fn(async () => ({
      id: "u2",
      email: "partner@example.com",
      isAdmin: true,
    })),
    ...over,
  } as AdminUsersClient;
}

function renderSection(client = makeClient(), localAuth = true) {
  renderIntl(
    <WithFmt>
      {(fmt) => (
        <UsersSection
          client={client}
          initial={USERS}
          meId="me"
          meIsAdmin
          localAuth={localAuth}
          fmt={fmt}
        />
      )}
    </WithFmt>,
  );
  return client;
}

/** The desktop table's row menu (phones render the same menu in a card). */
async function openMenu(email: string) {
  const table = screen.getByRole("table");
  const trigger = within(table).getByRole("button", { name: `Actions: ${email}` });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
}

beforeEach(() => {
  toast.current = makeToast();
});

describe("UsersSection", () => {
  it("summarizes the users and marks you and the admins", () => {
    expect(usersSummary(USERS)).toMatchObject({ count: 3, stored: 1024 ** 3 });
    expect(usersSummary(USERS).newest?.id).toBe("u3");
    renderSection();
    expect(screen.getByText("3 users · 1.00 GB stored · newest Dec 2, 2026")).toBeInTheDocument();
    const table = screen.getByRole("table");
    const me = within(table).getByRole("row", { name: /investor@example.com/ });
    expect(within(me).getByText("You")).toBeInTheDocument();
    expect(within(me).getByText("Admin")).toBeInTheDocument();
    const other = within(table).getByRole("row", { name: /admin2@example.com/ });
    expect(within(other).getByText("Admin")).toBeInTheDocument();
  });

  it("offers Set password and the admin switch only to local-login users, and never deletes you", async () => {
    renderSection();
    let menu = await openMenu("investor@example.com");
    expect(within(menu).queryByText("Delete user")).toBeNull();
    expect(within(menu).queryByText("Set password")).toBeNull();
    expect(within(menu).getByText("Reset onboarding")).toBeInTheDocument();
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    menu = await openMenu("partner@example.com");
    expect(within(menu).getByText("Set password")).toBeInTheDocument();
    expect(within(menu).getByText("Make admin")).toBeInTheDocument();
    expect(within(menu).queryByText("Reset onboarding")).toBeNull();
    expect(within(menu).getByText("Delete user")).toBeInTheDocument();
  });

  it("revokes tokens after the confirm, with the toast", async () => {
    const client = renderSection();
    fireEvent.click(within(await openMenu("partner@example.com")).getByText("Revoke tokens"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("partner@example.com")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke tokens" }));
    await waitFor(() => expect(client.adminRevokeUserTokens).toHaveBeenCalledWith("u2"));
    expect(toast.current!.done).toHaveBeenCalledWith("Revoked 1 token for partner@example.com");
    expect(client.getAdminUsers).toHaveBeenCalled();
  });

  it("deletes only after typing the word", async () => {
    const client = renderSection();
    fireEvent.click(within(await openMenu("partner@example.com")).getByText("Delete user"));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Delete user" });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByPlaceholderText("Delete"), {
      target: { value: "Delete" },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(client.adminDeleteUser).toHaveBeenCalledWith("u2"));
    expect(toast.current!.done).toHaveBeenCalledWith("partner@example.com deleted");
  });

  it("sets a password and shows it once", async () => {
    const client = renderSection();
    fireEvent.click(within(await openMenu("partner@example.com")).getByText("Set password"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Set password" }),
    );
    await waitFor(() => expect(client.adminSetUserPassword).toHaveBeenCalledWith("u2"));
    expect(await screen.findByDisplayValue("pw_reset")).toBeInTheDocument();
    expect(toast.current!.done).toHaveBeenCalledWith("New password set for partner@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByDisplayValue("pw_reset")).toBeNull());
  });

  it("makes and removes admins, and explains the last-admin refusal", async () => {
    const client = renderSection(
      makeClient({
        adminSetUserAdmin: vi
          .fn()
          .mockResolvedValueOnce({ id: "u2", email: "partner@example.com", isAdmin: true })
          .mockRejectedValueOnce(new ApiError(400, '{"error":"cannot_demote_last_admin"}')),
      }),
    );
    fireEvent.click(within(await openMenu("partner@example.com")).getByText("Make admin"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Make admin" }),
    );
    await waitFor(() => expect(client.adminSetUserAdmin).toHaveBeenCalledWith("u2", true));
    expect(toast.current!.done).toHaveBeenCalledWith("partner@example.com is now an admin");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(within(await openMenu("admin2@example.com")).getByText("Remove admin"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove admin" }),
    );
    expect(
      await screen.findByText("This is the last admin; make someone else an admin first."),
    ).toBeInTheDocument();
  });

  it("adds a user and shows the temporary password once", async () => {
    const client = renderSection(makeClient(), false);
    fireEvent.click(screen.getByRole("button", { name: "Add user" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Local sign-in is off on this server/)).toBeInTheDocument();
    const create = within(dialog).getByRole("button", { name: "Create user" });
    expect(create).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Email"), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(within(dialog).getByLabelText("Name (optional)"), {
      target: { value: "New" },
    });
    fireEvent.click(create);
    await waitFor(() =>
      expect(client.adminCreateUser).toHaveBeenCalledWith({
        email: "new@example.com",
        name: "New",
        isAdmin: false,
      }),
    );
    expect(await screen.findByDisplayValue("pw_temporary")).toBeInTheDocument();
    expect(toast.current!.done).toHaveBeenCalledWith("new@example.com created");
  });

  it("says when the email is taken", async () => {
    renderSection(
      makeClient({
        adminCreateUser: vi.fn(async () => {
          throw new ApiError(409, '{"error":"email_already_exists"}');
        }),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add user" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(/Local sign-in is off/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Email"), {
      target: { value: "partner@example.com" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create user" }));
    expect(
      await within(dialog).findByText("A user with this email already exists."),
    ).toBeInTheDocument();
  });
});
