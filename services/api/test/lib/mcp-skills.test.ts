/** The published skills pass the SDK's own checks strictly (frontmatter, name/dir match, limits). */
import { memorySkillFiles, SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { SKILL_FILES } from "@portfolio/ai-tools";
import { describe, expect, it } from "vitest";

describe("MCP skills catalog", () => {
  it("loads under strict mode with no warnings", async () => {
    const warnings: unknown[] = [];
    const catalog = await SkillsExtension.load(memorySkillFiles({ ...SKILL_FILES }), {
      strict: true,
      onWarning: (w) => warnings.push(w),
    });
    expect(warnings).toEqual([]);
    expect(catalog.entries.map((e) => e.uri)).toEqual([
      "skill://import-from-text/SKILL.md",
      "skill://monthly-review/SKILL.md",
      "skill://rebalancing-plan/SKILL.md",
      "skill://tax-year-check/SKILL.md",
    ]);
  });
});
