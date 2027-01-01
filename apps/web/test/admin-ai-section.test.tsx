import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@portfolio/api-client";
import type {
  AdminAiConnection,
  AdminAiModel,
  AdminAiResponse,
  AdminAiTask,
} from "@portfolio/api-client";
import { makeToast, renderIntl } from "./admin-test-utils";

const toast = vi.hoisted(() => ({ current: null as null | ReturnType<typeof makeToast> }));
vi.mock("@/components/ui/save-toast", async (orig) => ({
  ...(await orig<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => toast.current,
}));

import { AiSection, type AdminAiSectionClient } from "../src/components/admin/ai-section";

function conn(over: Partial<AdminAiConnection> & Pick<AdminAiConnection, "id" | "label">) {
  return {
    credential: "key",
    configured: false,
    hasKey: false,
    keyHint: null,
    hasUrl: false,
    url: null,
    optionalKey: false,
    keySource: null,
    local: false,
    allowDataCollection: null,
    ...over,
  } satisfies AdminAiConnection;
}

const CONNECTIONS: AdminAiConnection[] = [
  conn({
    id: "claude",
    label: "Claude (Anthropic)",
    configured: true,
    hasKey: true,
    keyHint: "••••7c1d",
    keySource: "db",
  }),
  conn({ id: "gemini", label: "Gemini (Google)", configured: true, keySource: "env" }),
  conn({ id: "openrouter", label: "OpenRouter" }),
  conn({
    id: "ollama",
    label: "Ollama (local)",
    credential: "url",
    configured: true,
    hasUrl: true,
    url: "http://192.168.1.20:11434",
    keySource: "db",
    local: true,
  }),
  conn({
    id: "openai-compatible",
    label: "OpenAI-compatible",
    credential: "url",
    optionalKey: true,
    local: true,
  }),
];

const task = (t: "vision" | "chat", over: Partial<AdminAiTask> = {}): AdminAiTask => ({
  task: t,
  provider: null,
  model: null,
  effort: null,
  usable: false,
  fallback: null,
  ...over,
});

const view = (over: Partial<AdminAiResponse> = {}): AdminAiResponse => ({
  connections: CONNECTIONS,
  tasks: [
    task("vision", { provider: "gemini", model: "gemini-3-flash", usable: true }),
    task("chat", {
      provider: "claude",
      model: "claude-sonnet-5-5",
      effort: "medium",
      usable: true,
    }),
  ],
  encryptionEnabled: true,
  ...over,
});

const MODELS: AdminAiModel[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", vision: true, tools: true },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", vision: true, tools: true },
];

function makeClient(over: Partial<AdminAiSectionClient> = {}): AdminAiSectionClient {
  return {
    updateAdminAiTask: vi.fn(async () => view()),
    updateAdminAiProvider: vi.fn(async () => view()),
    setAdminAiCredential: vi.fn(async () => view()),
    clearAdminAiCredential: vi.fn(async () => view()),
    listAdminAiModels: vi.fn(async () => ({ models: MODELS })),
    updateAdminImportSettings: vi.fn(async () => ({ strategy: "vision_only" as const })),
    ...over,
  } as AdminAiSectionClient;
}

function renderSection(
  client = makeClient(),
  initial = view(),
  strategy: "parser_first" | null = "parser_first",
) {
  renderIntl(<AiSection client={client} initial={initial} importStrategy={strategy} />);
  return client;
}

const row = (t: "vision" | "chat") => within(screen.getByTestId(`ai-task-${t}`));

beforeEach(() => {
  toast.current = makeToast();
});

describe("AiSection · who does what", () => {
  it("shows each task's provider, model, effort and where its input goes", async () => {
    renderSection();
    expect((row("vision").getByLabelText("Provider") as HTMLSelectElement).value).toBe("gemini");
    expect(
      row("vision").getByText("Uploaded screenshots and PDFs are sent to Gemini (Google)."),
    ).toBeInTheDocument();
    expect((row("chat").getByLabelText("Reasoning effort") as HTMLSelectElement).value).toBe(
      "medium",
    );
    await waitFor(() =>
      expect(row("chat").getByRole("combobox", { name: "Model: Assistant" })).toHaveTextContent(
        "Claude Sonnet 5.5",
      ),
    );
    // Only connected providers are offered (OpenRouter and OpenAI-compatible are not set up).
    const options = within(row("vision").getByLabelText("Provider"))
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(options).toEqual(["Off", "Claude (Anthropic)", "Gemini (Google)", "Ollama (local)"]);
  });

  it("a provider change waits for a model, then saves both with the toast", async () => {
    const client = renderSection();
    fireEvent.change(row("vision").getByLabelText("Provider"), { target: { value: "claude" } });
    expect(client.updateAdminAiTask).not.toHaveBeenCalled();
    expect(row("vision").getByText("saved once you pick one")).toBeInTheDocument();
    // The privacy line already names the new provider, and the list opens by itself.
    expect(
      row("vision").getByText("Uploaded screenshots and PDFs are sent to Claude (Anthropic)."),
    ).toBeInTheDocument();
    const list = await screen.findByRole("listbox");
    fireEvent.click(within(list).getByText("Claude Opus 5.5"));
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenCalledWith("vision", {
        provider: "claude",
        model: "claude-opus-5-5",
        effort: null,
      }),
    );
    await waitFor(() => expect(toast.current!.saved).toHaveBeenCalled());
  });

  it("Off saves at once; effort saves at once", async () => {
    const client = renderSection();
    fireEvent.change(row("chat").getByLabelText("Reasoning effort"), { target: { value: "high" } });
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenCalledWith("chat", {
        provider: "claude",
        model: "claude-sonnet-5-5",
        effort: "high",
      }),
    );
    fireEvent.change(row("vision").getByLabelText("Provider"), { target: { value: "" } });
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenCalledWith("vision", {
        provider: null,
        model: null,
        effort: null,
      }),
    );
  });

  it("the first step for screenshots and PDFs saves as soon as it is picked", async () => {
    const client = renderSection();
    const group = screen.getByRole("radiogroup", { name: "First step for screenshots and PDFs" });
    expect(within(group).getByRole("radio", { name: /Parser first/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(within(group).getByRole("radio", { name: /Always the AI/ }));
    await waitFor(() =>
      expect(client.updateAdminImportSettings).toHaveBeenCalledWith({ strategy: "vision_only" }),
    );
    expect(within(group).getByRole("radio", { name: /Always the AI/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("a task with no connected provider points at the connections", () => {
    renderSection(
      makeClient(),
      view({
        connections: CONNECTIONS.map((c) => ({ ...c, configured: false })),
        tasks: [task("vision"), task("chat")],
      }),
      null,
    );
    expect(row("chat").getByText("Off: no connected provider fits this task.")).toBeInTheDocument();
    expect(row("chat").getByRole("link", { name: "Connect a provider" })).toHaveAttribute(
      "href",
      "#ai-connections",
    );
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });
});

describe("AI task fallbacks", () => {
  const vision = (over: Partial<AdminAiTask> = {}) =>
    task("vision", { provider: "gemini", model: "gemini-3-flash", usable: true, ...over });
  const fallback = { provider: "claude", model: "claude-opus-5-5", usable: true, local: false };
  const select = () => row("vision").getByRole("combobox", { name: "Fallback" });

  it("shows a labeled fallback only on a task with a primary", async () => {
    renderSection(makeClient(), view({ tasks: [vision(), task("chat")] }));
    expect(select()).toHaveValue("");
    expect(row("chat").queryByRole("combobox", { name: "Fallback" })).toBeNull();
    await waitFor(() =>
      expect(
        row("vision").getByRole("combobox", { name: "Model: Document reading" }),
      ).toBeEnabled(),
    );
  });

  it("offers only other local providers for a local primary", async () => {
    renderSection(
      makeClient(),
      view({
        tasks: [vision({ provider: "ollama", model: "vision" })],
        connections: CONNECTIONS.map((c) =>
          c.id === "openai-compatible" ? { ...c, configured: true } : c,
        ),
      }),
    );
    expect(
      within(select())
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["None", "OpenAI-compatible"]);
    expect(row("vision").getByText(/Only local providers are available/)).toBeInTheDocument();
    fireEvent.change(select(), { target: { value: "openai-compatible" } });
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
    expect(row("vision").getAllByText(/stay on your own network/)).toHaveLength(2);
  });

  it("waits for a model, saves the pair and clears it with null", async () => {
    const client = makeClient({
      updateAdminAiTask: vi.fn(async (_task, input) =>
        view({ tasks: [vision({ fallback: input.fallback ? fallback : null })] }),
      ),
    });
    renderSection(client, view({ tasks: [vision()] }));
    expect(within(select()).queryByRole("option", { name: "Gemini (Google)" })).toBeNull();
    fireEvent.change(select(), { target: { value: "claude" } });
    expect(client.updateAdminAiTask).not.toHaveBeenCalled();
    const modelTrigger = row("vision").getByRole("combobox", { name: /Fallback model/ });
    const list = await screen.findByRole("listbox");
    fireEvent.click(await within(list).findByText("Claude Opus 5.5"));
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenNthCalledWith(1, "vision", {
        provider: "gemini",
        model: "gemini-3-flash",
        effort: null,
        fallback: { provider: "claude", model: "claude-opus-5-5" },
      }),
    );
    expect(row("vision").getByRole("combobox", { name: /Fallback model/ })).toBe(modelTrigger);
    expect(row("vision").getByText(/If the primary fails.+Claude/)).toBeInTheDocument();
    fireEvent.change(select(), { target: { value: "" } });
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenNthCalledWith(2, "vision", {
        provider: "gemini",
        model: "gemini-3-flash",
        effort: null,
        fallback: null,
      }),
    );
  });

  it("keeps a disconnected fallback visible and clearable", async () => {
    const client = renderSection(
      makeClient(),
      view({
        tasks: [vision({ fallback: { ...fallback, usable: false } })],
        connections: CONNECTIONS.map((c) => (c.id === "claude" ? { ...c, configured: false } : c)),
      }),
    );
    expect(select()).toHaveValue("claude");
    expect(row("vision").getByText(/This fallback is unavailable/)).toBeInTheDocument();
    expect(row("vision").getByRole("combobox", { name: /Fallback model/ })).toBeDisabled();
    await waitFor(() =>
      expect(row("vision").getByRole("combobox", { name: /Fallback model/ })).toHaveTextContent(
        "Claude Opus 5.5",
      ),
    );
    fireEvent.change(select(), { target: { value: "" } });
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenCalledWith("vision", {
        provider: "gemini",
        model: "gemini-3-flash",
        effort: null,
        fallback: null,
      }),
    );
  });

  it("clears a saved fallback that is already ineligible when the primary model changes", async () => {
    const localModel = { id: "llava", label: "LLaVA", vision: true, tools: true };
    const client = renderSection(
      makeClient({ listAdminAiModels: vi.fn(async () => ({ models: [localModel] })) }),
      view({
        tasks: [
          vision({
            provider: "ollama",
            model: "vision",
            fallback: { provider: "gemini", model: "gemini-3-flash", usable: false, local: false },
          }),
        ],
      }),
    );
    const trigger = row("vision").getByRole("combobox", { name: "Model: Document reading" });
    fireEvent.click(trigger);
    const list = await screen.findByRole("listbox");
    fireEvent.click(await within(list).findByText("LLaVA"));
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenCalledWith("vision", {
        provider: "ollama",
        model: "llava",
        effort: null,
        fallback: null,
      }),
    );
  });

  it("clears a saved fallback that becomes the new primary model", async () => {
    const client = renderSection(
      makeClient(),
      view({
        tasks: [
          vision({
            provider: "claude",
            model: "claude-sonnet-5-5",
            fallback: {
              provider: "claude",
              model: "claude-opus-5-5",
              usable: true,
              local: false,
            },
          }),
        ],
      }),
    );
    const trigger = row("vision").getByRole("combobox", { name: "Model: Document reading" });
    fireEvent.click(trigger);
    const list = await screen.findByRole("listbox");
    fireEvent.click(await within(list).findByText("Claude Opus 5.5"));
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenCalledWith("vision", {
        provider: "claude",
        model: "claude-opus-5-5",
        effort: null,
        fallback: null,
      }),
    );
  });

  it("clears a saved remote fallback on a local primary when the model changes", async () => {
    const localModel = { id: "llava", label: "LLaVA", vision: true, tools: true };
    const client = renderSection(
      makeClient({ listAdminAiModels: vi.fn(async () => ({ models: [localModel] })) }),
      view({
        tasks: [
          vision({
            provider: "ollama",
            model: "vision",
            fallback: {
              provider: "claude",
              model: "claude-opus-5-5",
              usable: true,
              local: false,
            },
          }),
        ],
      }),
    );
    const trigger = row("vision").getByRole("combobox", { name: "Model: Document reading" });
    fireEvent.click(trigger);
    const list = await screen.findByRole("listbox");
    fireEvent.click(await within(list).findByText("LLaVA"));
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenCalledWith("vision", {
        provider: "ollama",
        model: "llava",
        effort: null,
        fallback: null,
      }),
    );
  });

  it("Undo after an auto-cleared fallback restores the primary with the fallback still cleared", async () => {
    const localModel = { id: "llava", label: "LLaVA", vision: true, tools: true };
    const client = makeClient({
      listAdminAiModels: vi.fn(async () => ({ models: [localModel] })),
      updateAdminAiTask: vi.fn(async (_task, input) =>
        view({
          tasks: [
            vision({
              provider: input.provider ?? null,
              model: input.model ?? null,
              fallback: input.fallback ? { ...input.fallback, usable: true, local: false } : null,
            }),
          ],
        }),
      ),
    });
    renderSection(
      client,
      view({
        tasks: [
          vision({
            provider: "ollama",
            model: "vision",
            fallback: { provider: "gemini", model: "gemini-3-flash", usable: false, local: false },
          }),
        ],
      }),
    );
    const trigger = row("vision").getByRole("combobox", { name: "Model: Document reading" });
    fireEvent.click(trigger);
    const list = await screen.findByRole("listbox");
    fireEvent.click(await within(list).findByText("LLaVA"));
    await waitFor(() => expect(toast.current!.saved).toHaveBeenCalled());
    expect(client.updateAdminAiTask).toHaveBeenNthCalledWith(1, "vision", {
      provider: "ollama",
      model: "llava",
      effort: null,
      fallback: null,
    });
    const undo = toast.current!.saved.mock.calls[0]![0] as () => void;
    await act(async () => {
      undo();
    });
    await waitFor(() =>
      expect(client.updateAdminAiTask).toHaveBeenNthCalledWith(2, "vision", {
        provider: "ollama",
        model: "vision",
        effort: null,
        fallback: null,
      }),
    );
  });

  it.each([
    ["the fallback provider", "claude", MODELS[1]!],
    [
      "a local provider",
      "ollama",
      { id: "llama3.2-vision", label: "Llama 3.2 Vision", vision: true, tools: false },
    ],
  ])(
    "clears the remote fallback when switching the primary to %s",
    async (_label, provider, model) => {
      const client = renderSection(
        makeClient({
          listAdminAiModels: vi.fn(async (id) => ({ models: id === provider ? [model] : MODELS })),
        }),
        view({ tasks: [vision({ fallback })] }),
      );
      fireEvent.change(row("vision").getByLabelText("Provider"), { target: { value: provider } });
      expect(client.updateAdminAiTask).not.toHaveBeenCalled();
      const list = await screen.findByRole("listbox");
      fireEvent.click(await within(list).findByText(model.label));
      await waitFor(() =>
        expect(client.updateAdminAiTask).toHaveBeenCalledExactlyOnceWith("vision", {
          provider,
          model: model.id,
          effort: null,
          fallback: null,
        }),
      );
    },
  );

  it("shows the privacy rejection inline and restores the saved selection", async () => {
    const client = makeClient({
      updateAdminAiTask: vi.fn(async () => {
        throw new ApiError(400, JSON.stringify({ error: "fallback_not_local" }));
      }),
    });
    renderSection(client, view({ tasks: [vision()] }));
    fireEvent.change(select(), { target: { value: "claude" } });
    const list = await screen.findByRole("listbox");
    fireEvent.click(await within(list).findByText("Claude Opus 5.5"));
    expect(await row("vision").findByRole("alert")).toHaveTextContent(
      "Choose a local fallback when the primary is local.",
    );
    expect(select()).toHaveValue("");
  });
});

describe("AiSection · connections", () => {
  it("lists every provider with its chip, credential and status", () => {
    renderSection();
    expect(screen.getByText("5 providers · 3 connected · 2 not set up")).toBeInTheDocument();
    expect(screen.getByText("Key ••••7c1d")).toBeInTheDocument();
    expect(screen.getByText("Key from .env")).toBeInTheDocument();
    expect(screen.getByText("http://192.168.1.20:11434")).toBeInTheDocument();
    expect(screen.getByText("No URL")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set URL" })).toBeInTheDocument();
    expect(screen.getAllByText("Not set up")).toHaveLength(2);
  });

  it("Test reports the connection", async () => {
    const client = renderSection(
      makeClient({
        listAdminAiModels: vi.fn(async (id: string) =>
          id === "gemini" ? { models: [], error: "bad_key" } : { models: MODELS },
        ),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Test: Claude (Anthropic)" }));
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Test: Gemini (Google)" }));
    expect(await screen.findByText("Couldn't connect (bad_key).")).toBeInTheDocument();
    expect(client.listAdminAiModels).toHaveBeenCalledWith("gemini", "chat");
  });

  it("the OpenRouter retention switch saves at once", async () => {
    const client = renderSection();
    fireEvent.click(
      screen.getByRole("switch", { name: "Allow providers that may retain prompts" }),
    );
    await waitFor(() =>
      expect(client.updateAdminAiProvider).toHaveBeenCalledWith("openrouter", {
        allowDataCollection: true,
      }),
    );
  });

  it("a URL editor opens in its row and saves the connection", async () => {
    const client = renderSection();
    fireEvent.click(screen.getByRole("button", { name: "Edit URL: Ollama (local)" }));
    const input = screen.getByDisplayValue("http://192.168.1.20:11434");
    fireEvent.change(input, { target: { value: "http://10.0.0.2:11434" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    await waitFor(() =>
      expect(client.setAdminAiCredential).toHaveBeenCalledWith("ollama", {
        urlOverride: "http://10.0.0.2:11434",
      }),
    );
    expect(toast.current!.done).toHaveBeenCalledWith("Connection saved");
  });

  it("keeps the credential editor in a collapsible, instant under reduced motion", () => {
    renderSection();
    const edit = () => screen.getByRole("button", { name: "Edit URL: Ollama (local)" });
    expect(edit()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByDisplayValue("http://192.168.1.20:11434")).toBeNull();

    fireEvent.click(edit());
    expect(edit()).toHaveAttribute("aria-expanded", "true");
    const input = screen.getByDisplayValue("http://192.168.1.20:11434");
    const root = input.closest(".collapsible")!;
    expect(root).toHaveAttribute("data-open", "true");
    expect(root).not.toHaveAttribute("hidden");

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(edit());
      expect(edit()).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByDisplayValue("http://192.168.1.20:11434")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });
});
