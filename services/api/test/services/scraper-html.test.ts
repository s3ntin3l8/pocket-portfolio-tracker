import { describe, expect, it } from "vitest";
import {
  descendantElements,
  hasClass,
  parseHtml,
  textContent,
} from "../../src/services/scrapers/html.js";

describe("scraper html helpers", () => {
  const root = parseHtml(
    '<body><template><i class="a\n  b">in<!-- no -->side</i></template><p>after</p></body>',
  );

  it("walks elements in document order, template content included", () => {
    expect(descendantElements(root).map((e) => e.tagName)).toEqual([
      "html",
      "head",
      "body",
      "template",
      "i",
      "p",
    ]);
  });

  it("matches one class out of several and reads text without comments", () => {
    const i = descendantElements(root).find((e) => e.tagName === "i")!;
    expect(hasClass(i, "b")).toBe(true);
    expect(hasClass(i, "a b")).toBe(false);
    expect(textContent(root)).toBe("insideafter");
  });
});
