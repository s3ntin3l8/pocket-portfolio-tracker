import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { AddTransactionForm } from "../src/components/add-transaction-form";
import { ApiError } from "@portfolio/api-client";
import messages from "../messages/en.json";
import {
  getSourceDocumentUrl,
  m,
  makeClient,
  EDIT_INITIAL,
  tb,
  morePill,
} from "./add-transaction-form-helpers";

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ getSourceDocumentUrl }),
}));

describe("AddTransactionForm", () => {
  it("keeps a loan repayment's margin on edit and lets it be changed (#954)", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-loan"
          initial={{ ...EDIT_INITIAL, type: "loan_repayment", fees: "50000" }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );

    // Nonzero stored margin auto-opens the extras and is labelled as margin, not "Fees".
    expect(screen.getByLabelText(m.loanMargin)).toHaveValue("50,000");
    fireEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t-loan",
      expect.objectContaining({ fees: "50000" }),
    );

    fireEvent.change(screen.getByLabelText(m.loanMargin), { target: { value: "75000" } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(client.updateTransaction).toHaveBeenCalledTimes(2));
    expect(client.updateTransaction).toHaveBeenLastCalledWith(
      "p1",
      "t-loan",
      expect.objectContaining({ fees: "75000" }),
    );
  });

  describe("linking a loan repayment (#955)", () => {
    const LOAN = {
      loanId: "00000000-0000-4000-8000-000000000001",
      provider: "GALERI24",
      contractNo: "C-1",
      currency: "IDR",
      closedAt: null,
      installments: [
        { n: 1, dueDate: "2026-01-10", principal: "1000", margin: "100", status: "paid" as const },
        {
          n: 2,
          dueDate: "2026-02-10",
          principal: "1000",
          margin: "100",
          status: "overdue" as const,
        },
      ],
    };

    it("offers Loan repayment in Cash only when the portfolio has an open loan", async () => {
      const none = makeClient();
      const { unmount } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={none} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      await waitFor(() => expect(none.listLoans).toHaveBeenCalledWith("p1"));
      fireEvent.click(morePill());
      expect(screen.queryByRole("button", { name: messages.TxType.loan_repayment })).toBeNull();
      unmount();

      const some = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={some} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      expect(
        await screen.findByRole("button", { name: messages.TxType.loan_repayment }),
      ).toBeInTheDocument();
    });

    it("creates a repayment linked to the chosen loan and installment, prefilling the schedule amounts", async () => {
      const client = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      const onSuccess = vi.fn();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={client} portfolioId="p1" onSuccess={onSuccess} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      fireEvent.click(await screen.findByRole("button", { name: messages.TxType.loan_repayment }));
      fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
        target: { value: "2026-02-10" },
      });

      fireEvent.change(screen.getByLabelText(m.loan), { target: { value: LOAN.loanId } });
      // Paid installments are not offered.
      expect(screen.queryByRole("option", { name: /#1 /u })).toBeNull();
      fireEvent.change(screen.getByLabelText(m.installment), { target: { value: "2" } });
      fireEvent.click(screen.getByRole("button", { name: m.submit }));

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(client.createTransaction).toHaveBeenCalledWith(
        "p1",
        expect.objectContaining({
          type: "loan_repayment",
          price: "1000",
          fees: "100",
          currency: "IDR",
          loanId: LOAN.loanId,
          installmentN: 2,
        }),
      );
    });

    it.each([
      [409, "installment_already_paid", m.loanErrors.installment_already_paid],
      [409, "loan_closed", m.loanErrors.loan_closed],
      [400, "currency_mismatch", m.loanErrors.currency_mismatch],
      [404, "installment_not_found", m.loanErrors.installment_not_found],
      [404, "loan_not_found", m.loanErrors.loan_not_found],
      [500, "boom", m.error],
    ])("maps a %i %s rejection to its message", async (status, code, text) => {
      const client = makeClient({
        listLoans: vi.fn(async () => [LOAN]),
        createTransaction: vi.fn(async () => {
          throw new ApiError(status, JSON.stringify({ error: code }));
        }),
      });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={client} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      fireEvent.click(await screen.findByRole("button", { name: messages.TxType.loan_repayment }));
      fireEvent.change(screen.getByLabelText(tb.principal), { target: { value: "1000" } });
      fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
        target: { value: "2026-02-10" },
      });
      fireEvent.change(screen.getByLabelText(m.loan), { target: { value: LOAN.loanId } });
      fireEvent.click(screen.getByRole("button", { name: m.submit }));
      expect(await screen.findByText(text)).toBeInTheDocument();
    });

    it("requires a loan to create a repayment", async () => {
      const client = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={client} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      fireEvent.click(await screen.findByRole("button", { name: messages.TxType.loan_repayment }));
      fireEvent.change(screen.getByLabelText(tb.principal), { target: { value: "1000" } });
      fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
        target: { value: "2026-02-10" },
      });
      fireEvent.click(screen.getByRole("button", { name: m.submit }));
      expect(await screen.findByText(m.loanRequired)).toBeInTheDocument();
      expect(client.createTransaction).not.toHaveBeenCalled();
    });

    it("shows an existing link on edit, and keeps an auto-booked one read-only", async () => {
      const client = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm
            client={client}
            portfolioId="p1"
            transactionId="t-auto"
            initial={{
              ...EDIT_INITIAL,
              type: "loan_repayment",
              loanId: LOAN.loanId,
              installmentN: 1,
              externalId: `loan:${LOAN.loanId}:inst:1`,
            }}
          />
        </NextIntlClientProvider>,
      );
      await waitFor(() => expect(screen.getByLabelText(m.loan)).toHaveValue(LOAN.loanId));
      expect(screen.getByLabelText(m.installment)).toHaveValue("1");
      expect(screen.getByLabelText(m.loan)).toBeDisabled();
      expect(screen.getByLabelText(m.installment)).toBeDisabled();
      expect(screen.getByText(m.loanLinkLocked)).toBeInTheDocument();
    });
  });
});
