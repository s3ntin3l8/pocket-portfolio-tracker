// @vitest-environment jsdom
/* global document */
import { afterEach, describe, expect, it } from "vitest";
import { maskDemoValues } from "../visual/hooks.mjs";

// What React holds once it has committed the hydration of these nodes: a root on `document` whose
// current tree has one fiber per node.
let fibers = null;
const hydrate = (...nodes) => {
  for (const node of nodes) fibers = { stateNode: node, sibling: fibers };
  document.__reactContainer$test = { stateNode: { current: { child: fibers } } };
};
const run = (options) => maskDemoValues({ intervalMs: 1, ...options });
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  document.body.innerHTML = "";
  delete document.__reactContainer$test;
  fibers = null;
});

describe("maskDemoValues", () => {
  it("leaves a server-rendered value alone until React has hydrated it (#1597)", async () => {
    // As the server sends `{tok.tokenPrefix}…`: two text nodes with a comment between them.
    document.body.innerHTML = "<span>pt_abc123<!-- -->…</span>";
    const span = document.querySelector("span");
    const done = run();
    await tick();
    expect(span.textContent).toBe("pt_abc123…");

    // The element alone is not enough while its text children are still to be compared.
    hydrate(span);
    await tick();
    expect(span.textContent).toBe("pt_abc123…");

    hydrate(span.firstChild);
    await done;
    expect(span.textContent).toBe("pt_masked…");
  });

  it("masks a lone string child and attributes once their element is hydrated", async () => {
    document.body.innerHTML =
      '<code>/tmp/pocket-demo-Ab12cd/storage</code><input value="pt_abc123" title="pt_abc123">';
    const [code, input] = document.body.children;
    hydrate(code, input);
    await run();
    expect(code.textContent).toBe("/tmp/pocket-demo-masked/storage");
    expect(input.value).toBe("pt_masked");
    expect(input.getAttribute("title")).toBe("pt_masked");
  });

  it("does not count a fiber key from a render that is not committed yet", async () => {
    document.body.innerHTML = "<span>pt_abc123</span>";
    document.querySelector("span").__reactFiber$test = {};
    hydrate();
    await expect(run({ tries: 3 })).rejects.toThrow("never hydrated");
  });

  it("holds attributes back until their element is hydrated, and names it", async () => {
    document.body.innerHTML = '<button class="copy" title="pt_abc123">Copy</button>';
    const button = document.querySelector("button");
    hydrate();
    await expect(run({ tries: 3 })).rejects.toThrow('<button class="copy"> never hydrated');
    expect(button.getAttribute("title")).toBe("pt_abc123");
  });

  it("fails when a value is still visible after masking", async () => {
    // Split over two text nodes, so neither matches on its own.
    document.body.innerHTML = "<p>pt_ab<!-- -->cdefg</p>";
    await expect(run()).rejects.toThrow("still visible");
  });

  it("fails instead of rewriting a value that never hydrates", async () => {
    document.body.innerHTML = "<span>pt_abc123</span>";
    await expect(run({ tries: 3 })).rejects.toThrow("no React root");
    expect(document.body.textContent).toBe("pt_abc123");
  });

  it("does not wait on a page with nothing to mask", async () => {
    document.body.innerHTML = "<p>Settings</p>";
    await expect(run({ tries: 0 })).resolves.toBeUndefined();
  });
});
