import { MAX_PROPOSED_TRANSACTIONS, type ApiClient } from "@portfolio/api-client";
import { describe, expect, it } from "vitest";
import { createTools, GLOSSARY, PLAYBOOKS, promptText, SKILL_FILES } from "../src/index.js";

const toolNames = new Set(createTools({} as ApiClient, { write: true }).map((t) => t.name));
/** Words in snake_case that name tools (anything else in the text is plain prose). */
const mentionedTools = (text: string) =>
  [...text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]).filter((w) => w !== "asset_class");

describe("playbooks", () => {
  it.each(Object.values(PLAYBOOKS))("$name only names tools that exist", (p) => {
    const names = mentionedTools(p.steps);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(toolNames, name).toContain(name);
  });

  it("renders a prompt from the same steps a skill carries", () => {
    for (const p of Object.values(PLAYBOOKS)) {
      expect(promptText(p)).toContain(p.steps);
      expect(SKILL_FILES[`${p.name}/SKILL.md`]).toContain(p.steps);
    }
    expect(promptText(PLAYBOOKS.taxYearCheck, "2025")).toMatch(/for 2025\./);
    expect(promptText(PLAYBOOKS.taxYearCheck)).toMatch(/for the current year\./);
    // A skill has no arguments, so any default a tool needs must be in its steps.
    expect(SKILL_FILES["rebalancing-plan/SKILL.md"]).toMatch(/asset_class if none was named/);
    // A named dimension reaches the prompt without being overridden by the default.
    expect(promptText(PLAYBOOKS.rebalancingPlan, "currency")).toMatch(
      /by currency \(the dimension for get_rebalancing\)/,
    );
    // The trade limit is the schema's own, not a copy.
    expect(SKILL_FILES["import-from-text/SKILL.md"]).toContain(
      `at most ${MAX_PROPOSED_TRANSACTIONS} trades per call`,
    );
  });
});

describe("SKILL_FILES", () => {
  it("has one SKILL.md per playbook, named after its directory", () => {
    expect(Object.keys(SKILL_FILES).sort()).toEqual(
      Object.values(PLAYBOOKS)
        .map((p) => `${p.name}/SKILL.md`)
        .sort(),
    );
    for (const [path, md] of Object.entries(SKILL_FILES)) {
      const dir = path.split("/")[0]!;
      expect(md).toMatch(new RegExp(`^---\\nname: ${dir}\\ndescription: ".+"\\n---\\n`));
    }
  });

  it("never names a skill 'pocket' (clients prefix skills with the server name)", () => {
    expect(Object.keys(SKILL_FILES).some((p) => p.startsWith("pocket/"))).toBe(false);
  });

  it("carries the glossary rules", () => {
    const firstRule = GLOSSARY.split("\n").find((l) => l.startsWith("- "))!;
    for (const md of Object.values(SKILL_FILES)) expect(md).toContain(firstRule);
  });
});
