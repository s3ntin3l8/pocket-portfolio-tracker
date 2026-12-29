import { describe, expect, it } from "vitest";
import { trimTrailingSlashes } from "../src/lib/trim-trailing-slashes.js";

describe("trimTrailingSlashes", () => {
  it("removes only the trailing slashes", () => {
    expect(trimTrailingSlashes("http://host/a//v1///")).toBe("http://host/a//v1");
    expect(trimTrailingSlashes("http://host")).toBe("http://host");
    expect(trimTrailingSlashes("///")).toBe("");
    expect(trimTrailingSlashes("")).toBe("");
  });
});
