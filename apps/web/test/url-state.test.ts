import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  healOnLeave,
  replaceUrlParam,
  resetShallowUrlHealForTests,
  syncUrlParams,
} from "../src/lib/url-state";

describe("url-state", () => {
  beforeEach(() => {
    resetShallowUrlHealForTests();
    window.history.replaceState(null, "", "/en/income#section");
  });

  afterEach(() => {
    resetShallowUrlHealForTests();
    vi.restoreAllMocks();
  });

  it("replaceUrlParam strips Next history keys and keeps custom state", () => {
    window.history.replaceState(
      {
        __NA: true,
        _N: true,
        __PRIVATE_NEXTJS_INTERNALS_TREE: ["", {}],
        backToCloseMarkerId: "marker-1",
        custom: "keep",
      },
      "",
      "/en/income#section",
    );
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    replaceUrlParam("group", "instrument");

    expect(replaceSpy).toHaveBeenCalledTimes(1);
    const [state, title, url] = replaceSpy.mock.calls[0]!;
    expect(state).toEqual({ backToCloseMarkerId: "marker-1", custom: "keep" });
    expect(state).not.toHaveProperty("__NA");
    expect(state).not.toHaveProperty("_N");
    expect(state).not.toHaveProperty("__PRIVATE_NEXTJS_INTERNALS_TREE");
    expect(title).toBe("");
    expect(url).toBe("/en/income?group=instrument#section");
  });

  it("replaceUrlParam deletes a param when value is null and no-ops if unchanged", () => {
    replaceUrlParam("group", "instrument");
    expect(window.location.search).toBe("?group=instrument");

    const replaceSpy = vi.spyOn(window.history, "replaceState");
    replaceUrlParam("group", "instrument");
    expect(replaceSpy).not.toHaveBeenCalled();

    replaceUrlParam("group", null);
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("#section");
  });

  it("syncUrlParams updates and deletes multiple params while preserving custom state", () => {
    window.history.replaceState(
      {
        __NA: true,
        backToCloseMarkerId: "marker-2",
      },
      "",
      "/en/savings?scope=all&years=10",
    );
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    syncUrlParams({ projection: "1", years: null });

    expect(replaceSpy).toHaveBeenCalledTimes(1);
    const [state, , url] = replaceSpy.mock.calls[0]!;
    expect(state).toEqual({ backToCloseMarkerId: "marker-2" });
    expect(url).toBe("/en/savings?scope=all&projection=1");
  });

  it("healOnLeave shares one popstate listener and refreshes once when armed twice", () => {
    // The two mechanisms (report detail and a shallow URL write) each pass their own router
    // wrapper, so the shared heal must refresh once total, not once per router object.
    const detailRouter = { refresh: vi.fn() };
    const shallowRouter = { refresh: vi.fn() };
    healOnLeave(detailRouter, () => true);
    healOnLeave(shallowRouter, () => true);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(detailRouter.refresh.mock.calls.length + shallowRouter.refresh.mock.calls.length).toBe(
      1,
    );
  });

  it("clears the armed heal when a client navigation pushes a new entry", () => {
    const router = { refresh: vi.fn() };
    healOnLeave(router, () => true);
    window.history.pushState({}, "", "/en/holdings");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("keeps the armed heal across a shallow same-pathname replace", () => {
    const router = { refresh: vi.fn() };
    let pending = true;
    healOnLeave(router, () => pending);
    pending = false;
    replaceUrlParam("group", "instrument");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("clears the armed heal when a replace navigates to another pathname", () => {
    const router = { refresh: vi.fn() };
    healOnLeave(router, () => true);
    window.history.replaceState(null, "", "/en/holdings");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("syncUrlParams handles null history.state", () => {
    window.history.replaceState(null, "", "/en/accounts");
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    syncUrlParams({ sheet: "add-person" });

    expect(replaceSpy).toHaveBeenCalledWith({}, "", "/en/accounts?sheet=add-person");
  });
});
