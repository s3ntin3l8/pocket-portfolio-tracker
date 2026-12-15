import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ApiError } from "@portfolio/api-client";
import type {
  AssistantAttachmentCapability,
  AssistantConversation,
  AssistantEvent,
  AssistantStatus,
} from "@portfolio/api-client";
import messages from "../messages/en.json";
import { AssistantButton } from "@/components/assistant/assistant-button";
import { AssistantProvider } from "@/components/assistant/assistant-provider";
import {
  AssistantAttachmentsToggle,
  AttachmentsWarning,
} from "@/components/settings-sections/assistant-attachments-toggle";
import { useAssistantChat } from "@/lib/use-assistant-chat";
import { useComposerAttachments } from "@/lib/use-composer-attachments";
import { acceptedAttachmentTypes, readAttachment } from "@/lib/read-attachment";
import { downscaleImage, fitWithin } from "@/lib/downscale-image";

const A = messages.Assistant;
const S = messages.Settings;

let status: AssistantStatus;
type Sent = {
  messages: {
    role: string;
    content: string;
    attachments?: { name: string; mediaType: string; data: string }[];
  }[];
};
const sent: Sent[] = [];
const events: AssistantEvent[] = [
  { type: "message", text: "Drafted." },
  { type: "done", rounds: 1 } as AssistantEvent,
];

const client = {
  getAssistantStatus: vi.fn(async () => status),
  streamAssistantChat: vi.fn(async function* (body: Sent) {
    sent.push(structuredClone(body));
    for (const e of events) yield e;
  }),
  putPreferences: vi.fn(async (_p: unknown) => ({})),
};
vi.mock("@/lib/api", () => ({ useApiClient: () => client }));
const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ refresh }),
  // The panel's "allow attachments" hint links to Settings.
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const capability = (over: Partial<AssistantAttachmentCapability> = {}) => ({
  enabled: true,
  optedIn: true,
  images: "yes" as const,
  pdf: true,
  ...over,
});
const baseStatus = (
  attachments?: AssistantAttachmentCapability,
  local = false,
): AssistantStatus => ({
  available: true,
  provider: "claude",
  label: "Claude (Anthropic)",
  local,
  ...(attachments ? { attachments } : {}),
});

function Shell({ children }: { children?: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <AssistantProvider serverScope="all">
        <AssistantButton />
        {children}
      </AssistantProvider>
    </NextIntlClientProvider>
  );
}
async function openPanel() {
  fireEvent.click(await screen.findByRole("button", { name: A.open }));
  return screen.findByRole("dialog");
}
const ask = (text: string) => {
  fireEvent.change(screen.getByLabelText(A.inputLabel), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: A.send }));
};
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const pick = (...files: File[]) => fireEvent.change(fileInput(), { target: { files } });
const png = (name = "stmt.png") =>
  new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });
const pdf = (name = "stmt.pdf") =>
  new File([new Uint8Array([37, 80, 68, 70])], name, { type: "application/pdf" });

beforeEach(() => {
  sent.length = 0;
  status = baseStatus(capability());
  client.getAssistantStatus.mockClear();
  client.streamAssistantChat.mockClear();
  client.putPreferences.mockClear();
  refresh.mockClear();
  window.history.replaceState({}, "", "/");
});

describe("the attach control", () => {
  it("is absent by default (no capability, or not opted in)", async () => {
    status = baseStatus();
    render(<Shell />);
    await openPanel();
    expect(screen.queryByRole("button", { name: A.attach })).toBeNull();
    expect(fileInput()).toBeNull();
  });

  it("is absent when the preference is off, and points at the setting when the model could read a document", async () => {
    status = baseStatus(capability({ enabled: false, optedIn: false }));
    render(<Shell />);
    await openPanel();
    expect(screen.queryByRole("button", { name: A.attach })).toBeNull();
    const link = screen.getByRole("link", { name: "Allow attachments in Settings" });
    expect(link).toHaveAttribute("href", "/settings/assistant");
  });

  it("offers no setting hint when the model can't read images", async () => {
    status = baseStatus(capability({ enabled: false, optedIn: false, images: "no" }));
    render(<Shell />);
    await openPanel();
    expect(screen.queryByRole("link", { name: /attachments/i })).toBeNull();
  });

  it("does not tell an opted-in session without write access to turn the setting on", async () => {
    // A read-only token: the preference is already on, so Settings can't fix it.
    status = baseStatus(capability({ enabled: false, optedIn: true }));
    render(<Shell />);
    await openPanel();
    expect(screen.queryByRole("button", { name: A.attach })).toBeNull();
    expect(screen.queryByRole("link", { name: /attachments/i })).toBeNull();
  });

  it("shows a paperclip when enabled, and the disclosure says documents go unredacted", async () => {
    render(<Shell />);
    await openPanel();
    expect(screen.getByRole("button", { name: A.attach })).toBeEnabled();
    expect(
      screen.getByText(A.disclosureCloudAttachments.replaceAll("{provider}", "Claude (Anthropic)")),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Answers use your portfolio figures.*never shared\.$/)).toBeNull();
  });

  it("uses the local wording for a provider on the user's own server", async () => {
    status = baseStatus(capability(), true);
    render(<Shell />);
    await openPanel();
    expect(screen.getByText(A.disclosureLocalAttachments)).toBeInTheDocument();
  });

  it("limits the picker to what the model reads", async () => {
    status = baseStatus(capability({ images: "no", pdf: false }));
    render(<Shell />);
    await openPanel();
    expect(fileInput().accept).toBe("application/pdf");
    expect(acceptedAttachmentTypes(capability())).toEqual([
      "image/png",
      "image/jpeg",
      "image/webp",
      "application/pdf",
    ]);
  });
});

describe("attaching and sending", () => {
  it("shows chips with a remove button, and the one-line warning on the first attach only", async () => {
    render(<Shell />);
    await openPanel();
    pick(png("one.png"));
    const files = await screen.findByRole("list", { name: A.attachedFiles });
    expect(within(files).getByText("one.png")).toBeInTheDocument();
    expect(
      screen.getByText(A.attachWarning.replaceAll("{provider}", "Claude (Anthropic)")),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove one.png" }));
    expect(screen.queryByRole("list", { name: A.attachedFiles })).toBeNull();

    // A second attach in the same session doesn't warn again.
    pick(png("two.png"));
    await screen.findByText("two.png");
    expect(screen.queryByText(/sent to Claude \(Anthropic\) unredacted/)).toBeNull();
  });

  it("sends base64 attachments with the turn, names them in the bubble, and clears the composer", async () => {
    render(<Shell />);
    await openPanel();
    pick(png("stmt.png"), pdf("note.pdf"));
    await screen.findByText("note.pdf");
    ask("Record this trade");

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.messages).toEqual([
      {
        role: "user",
        content: "Record this trade",
        attachments: [
          { name: "stmt.png", mediaType: "image/png", data: "AQID" },
          { name: "note.pdf", mediaType: "application/pdf", data: "JVBERg==" },
        ],
      },
    ]);
    const bubble = await screen.findByRole("list", { name: A.attachedFiles });
    expect(within(bubble).getByText("stmt.png")).toBeInTheDocument();
    // The composer chips are gone (the only list left is the bubble's).
    expect(screen.getAllByRole("list", { name: A.attachedFiles })).toHaveLength(1);
    await screen.findByText("Drafted.");
  });

  it("sends the document once: a follow-up names it instead, and New chat drops it", async () => {
    render(<Shell />);
    await openPanel();
    pick(png());
    await screen.findByText("stmt.png");
    ask("Record this");
    await screen.findByText("Drafted.");

    ask("What was the price?");
    await waitFor(() => expect(sent).toHaveLength(2));
    // The turn says the file is no longer at hand.
    expect(screen.getByText(A.attachRead)).toBeInTheDocument();
    // The answered turn's file is not sent (or billed) again: its name stands in for it.
    expect(sent[1]!.messages[0]).toEqual({ role: "user", content: "Record this\n📎 stmt.png" });
    expect(sent[1]!.messages.at(-1)!.attachments).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: A.newChat }));
    ask("Fresh start");
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]!.messages).toEqual([{ role: "user", content: "Fresh start" }]);
  });

  it("gives the files and the text back when the API refuses the documents", async () => {
    client.streamAssistantChat.mockImplementationOnce(async function* (body: Sent) {
      sent.push(structuredClone(body));
      throw new ApiError(400, '{"error":"attachment_unsupported"}');
    });
    render(<Shell />);
    await openPanel();
    pick(png("stmt.png"));
    await screen.findByText("stmt.png");
    ask("Record this trade");

    // The refusal is shown, the chip is back to retry or remove, and the text is restored.
    expect(await screen.findByRole("alert")).toHaveTextContent(A.errors.attachment_unsupported);
    expect(await screen.findByRole("button", { name: "Remove stmt.png" })).toBeInTheDocument();
    expect(screen.getByLabelText(A.inputLabel)).toHaveValue("Record this trade");
    // The failed turn no longer lists the file as sent, and the retry sends it again.
    expect(screen.queryByRole("list", { name: A.attachedFiles })?.textContent).toContain(
      "stmt.png",
    );
    fireEvent.click(screen.getByRole("button", { name: A.send }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.messages.at(-1)!.attachments).toHaveLength(1);
  });

  it("refuses a wrong type, an oversize file, and more than 10 files", async () => {
    render(<Shell />);
    await openPanel();

    pick(new File(["x"], "evil.exe", { type: "application/x-msdownload" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(A.attachErrors.type);

    const big = png("big.png");
    Object.defineProperty(big, "size", { value: 5 * 1024 * 1024 + 1 });
    pick(big);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(A.attachErrors.size));

    pick(...Array.from({ length: 11 }, (_, i) => png(`${i + 1}.png`)));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(A.attachErrors.count));
    expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(10);
    expect(screen.getByRole("button", { name: A.attach })).toBeDisabled();
  });

  it("refuses a file that takes the message past the combined size", async () => {
    render(<Shell />);
    await openPanel();
    const sized = (name: string, mb: number) => {
      const f = png(name);
      Object.defineProperty(f, "size", { value: mb * 1024 * 1024 });
      return f;
    };
    pick(sized("a.png", 4), sized("b.png", 4), sized("c.png", 4), sized("d.png", 4));
    await screen.findByText("d.png");
    expect(screen.queryByRole("alert")).toBeNull();
    pick(sized("e.png", 4));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(A.attachErrors.total));
    expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(4);
  });
});

describe("a conversation reopened from History", () => {
  it("shows the file names and says the file must be attached again", async () => {
    const stored: AssistantConversation = {
      id: "33333333-3333-3333-3333-333333333333",
      title: "t",
      scope: null,
      updatedAt: "2026-01-01T00:00:00Z",
      messages: [
        { role: "user", content: "Record this\n📎 stmt.pdf" },
        { role: "assistant", content: "What is the price?" },
      ],
    };
    const { result } = renderHook(() =>
      useAssistantChat(
        {
          streamAssistantChat: client.streamAssistantChat as never,
          listAssistantConversations: async () => ({ conversations: [] }),
          getAssistantConversation: async () => stored,
        },
        () => "all",
      ),
    );
    await act(async () => {
      await result.current.history!.open(stored.id);
    });
    expect(result.current.turns[0]).toMatchObject({
      content: "Record this",
      attachments: [{ name: "stmt.pdf", reattach: true }],
    });

    // The next question carries no file: it was never stored.
    act(() => void result.current.send("It is 10 EUR"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.messages.every((m) => m.attachments === undefined)).toBe(true);
  });
});

describe("the combined size budget", () => {
  it("counts the files a failed turn still carries", async () => {
    const mb = 1024 * 1024;
    const { result } = renderHook(() => useComposerAttachments(undefined, 3, 15 * mb));
    const four = png("d.png");
    Object.defineProperty(four, "size", { value: 4 * mb });
    await act(() => result.current.add([four]));
    expect(result.current.error).toBe("total");
    expect(result.current.files).toHaveLength(0);

    const two = png("e.png");
    Object.defineProperty(two, "size", { value: 2 * mb });
    await act(() => result.current.add([two]));
    expect(result.current.files).toHaveLength(1);
  });
});

describe("the files the next request still carries", () => {
  const file = { name: "s.png", mediaType: "image/png" as const, data: "AQID" };
  const hook = () =>
    renderHook(() =>
      useAssistantChat({ streamAssistantChat: client.streamAssistantChat as never }, () => "all"),
    );

  it("is none once the turn was answered", async () => {
    const { result } = hook();
    act(() => void result.current.send("first", [file]));
    await waitFor(() => expect(result.current.streaming).toBe(false));
    expect(result.current.sentFiles).toBe(0);
  });

  it("keeps the files of a turn that failed, and sends them again with the next message", async () => {
    client.streamAssistantChat.mockImplementationOnce(async function* (body: Sent) {
      sent.push(structuredClone(body));
      yield { type: "error", error: "provider_unreachable" };
    });
    const { result } = hook();
    act(() => void result.current.send("first", [file]));
    await waitFor(() => expect(result.current.streaming).toBe(false));
    expect(result.current.sentFiles).toBe(1);
    expect(result.current.sentBytes).toBe(3);

    act(() => void result.current.send("again"));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.messages[0]!.attachments).toHaveLength(1);
    await waitFor(() => expect(result.current.streaming).toBe(false));
    expect(result.current.sentFiles).toBe(0);
  });
});

describe("readAttachment", () => {
  it("reads base64 and refuses what the API would refuse", async () => {
    expect(await readAttachment(png())).toMatchObject({
      ok: true,
      attachment: { name: "stmt.png", mediaType: "image/png", data: "AQID", size: 3 },
    });
    expect(await readAttachment(png(), ["application/pdf"])).toEqual({
      ok: false,
      problem: "type",
    });
    const empty = new File([], "e.png", { type: "image/png" });
    expect(await readAttachment(empty)).toEqual({ ok: false, problem: "read" });
  });

  it("applies the size limit to the downscaled picture, and sends its type", async () => {
    const photo = new File([new Uint8Array(6 * 1024 * 1024)], "photo.webp", {
      type: "image/webp",
    });
    // As picked it is over the cap.
    expect(await readAttachment(photo, undefined, async (f) => f)).toEqual({
      ok: false,
      problem: "size",
    });
    const small = async () =>
      new File([new Uint8Array([1, 2, 3])], "photo.webp", { type: "image/jpeg" });
    expect(await readAttachment(photo, undefined, small)).toMatchObject({
      ok: true,
      attachment: { name: "photo.webp", mediaType: "image/jpeg", data: "AQID", size: 3 },
    });
  });
});

describe("fitWithin", () => {
  it("leaves a picture that fits alone and scales a larger one by its longer edge", () => {
    expect(fitWithin(1290, 2400)).toBeNull();
    expect(fitWithin(2576, 2576)).toBeNull();
    expect(fitWithin(4032, 3024)).toEqual({ width: 2576, height: 1932 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1932, height: 2576 });
    expect(fitWithin(0, 5000)).toBeNull();
  });
});

describe("downscaleImage", () => {
  it("returns the file untouched when the browser cannot decode images, and for a PDF", async () => {
    const pdf = new File([new Uint8Array([1])], "a.pdf", { type: "application/pdf" });
    expect(await downscaleImage(pdf)).toBe(pdf);
    const pic = png();
    expect(await downscaleImage(pic)).toBe(pic);
  });

  it("scales a large picture down and keeps the original when that is not smaller", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 4032, height: 3024, close }));
    const drawn: number[][] = [];
    let out: Blob | null = new Blob([new Uint8Array(10)], { type: "image/png" });
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: (...a: unknown[]) => drawn.push(a.slice(1) as number[]) }),
      toBlob: (cb: (b: Blob | null) => void) => cb(out),
    };
    const create = vi
      .spyOn(document, "createElement")
      .mockReturnValue(canvas as unknown as HTMLElement);
    try {
      const big = new File([new Uint8Array(100)], "shot.png", { type: "image/png" });
      const scaled = await downscaleImage(big);
      expect(scaled).not.toBe(big);
      expect(scaled.size).toBe(10);
      expect(scaled.name).toBe("shot.png");
      expect([canvas.width, canvas.height]).toEqual([2576, 1932]);
      expect(drawn[0]).toEqual([0, 0, 2576, 1932]);
      expect(close).toHaveBeenCalled();

      out = new Blob([new Uint8Array(500)], { type: "image/png" });
      expect(await downscaleImage(big)).toBe(big);
      out = null;
      expect(await downscaleImage(big)).toBe(big);
    } finally {
      create.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe("AssistantAttachmentsToggle", () => {
  const renderToggle = (
    enabled: boolean,
    st: AssistantStatus | null = baseStatus(capability()),
  ) => {
    if (st) status = st;
    return render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantProvider serverScope="all">
          <AssistantAttachmentsToggle enabled={enabled} />
          <AttachmentsWarning />
        </AssistantProvider>
      </NextIntlClientProvider>,
    );
  };

  it("turns attachments on, off and back, saving the preference", async () => {
    renderToggle(false);
    const sw = screen.getByRole("switch", { name: S.assistantAttachmentsLabel });
    expect(sw).not.toBeChecked();
    fireEvent.click(sw);
    await waitFor(() =>
      expect(client.putPreferences).toHaveBeenCalledWith({ assistantAttachments: true }),
    );
    await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
    expect(refresh).toHaveBeenCalled();

    // Off needs no confirmation: nothing is stored.
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() =>
      expect(client.putPreferences).toHaveBeenLastCalledWith({ assistantAttachments: false }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the provider in the warning once the status is known", async () => {
    renderToggle(false);
    expect(
      await screen.findByText(
        S.assistantAttachmentsWarning.replaceAll("{provider}", "Claude (Anthropic)"),
      ),
    ).toBeInTheDocument();
  });

  it("uses local wording for a provider on the user's own server", async () => {
    renderToggle(false, baseStatus(capability(), true));
    expect(await screen.findByText(S.assistantAttachmentsWarningLocal)).toBeInTheDocument();
  });

  it("falls back to generic wording before the status is known", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantAttachmentsToggle enabled={false} />
        <AttachmentsWarning />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(S.assistantAttachmentsWarningGeneric)).toBeInTheDocument();
  });

  it("says it could not save and puts the switch back when saving fails", async () => {
    client.putPreferences.mockRejectedValueOnce(new Error("boom"));
    renderToggle(false);
    fireEvent.click(screen.getByRole("switch", { name: S.assistantAttachmentsLabel }));
    await waitFor(() =>
      expect(document.getElementById("pocket-save-toast-announcer")).toHaveTextContent(
        messages.SaveToast.failed,
      ),
    );
    expect(screen.getByRole("switch", { name: S.assistantAttachmentsLabel })).not.toBeChecked();
  });

  it("is described by the warning", () => {
    renderToggle(false);
    const sw = screen.getByRole("switch", { name: S.assistantAttachmentsLabel });
    expect(document.getElementById(sw.getAttribute("aria-describedby")!)).toHaveTextContent(
      /The whole document is sent/,
    );
  });
});
