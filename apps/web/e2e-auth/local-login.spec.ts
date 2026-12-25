import { expect, test } from "@playwright/test";

const email = "admin@example.com";
const password = "e2e-only-password"; // pragma: allowlist secret

test("first-run setup, local sign-in, a session-backed page and sign-out", async ({
  page,
  context,
}) => {
  const signInButton = page.getByRole("button", { name: "Sign in", exact: true });
  const setupHeading = page.getByRole("heading", { name: "Create your admin account" });

  await test.step("the first-run form creates the admin account", async () => {
    await page.goto("/en");
    await expect(setupHeading).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    // A new user is sent to onboarding. Skipping it is a write through /api/backend.
    // The app swallows a failed write, so check its response here.
    const [onboarding] = await Promise.all([
      page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/backend/me/onboarding/complete",
      ),
      page.getByRole("button", { name: "Skip setup" }).click(),
    ]);
    expect(onboarding.status()).toBe(200);
    // The heading, not the URL alone: the URL can read /holdings before a redirect lands.
    await expect(page.getByRole("heading", { name: "No portfolio yet" })).toBeVisible();
    await page.waitForURL("**/en/holdings");
  });

  await test.step("signing in with those credentials lands on the app", async () => {
    // Setup signed us in already: drop the session to go through the sign-in form.
    await context.clearCookies();
    await page.goto("/en");
    await expect(signInButton).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await signInButton.click();
    await page.waitForURL("**/en/holdings");
    // No depots yet. The empty state needs a successful server read with the session.
    await expect(page.getByRole("heading", { name: "No portfolio yet" })).toBeVisible();
    await expect(page.getByText("Can't reach the API")).toHaveCount(0);
  });

  await test.step("a browser request through /api/backend carries the session", async () => {
    const [response] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === "/api/backend/me"),
      page.evaluate(() => fetch("/api/backend/me").then((r) => r.status)),
    ]);
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ email });
  });

  await test.step("signing out ends the session", async () => {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(signInButton).toBeVisible();
    await page.goto("/en/holdings");
    await page.waitForURL(/\/en\/?$/);
    await expect(signInButton).toBeVisible();
  });

  await test.step("the first-run form does not come back", async () => {
    await page.goto("/");
    await expect(signInButton).toBeVisible();
    await expect(setupHeading).toHaveCount(0);
  });
});
