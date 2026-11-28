import { GLOSSARY } from "./glossary.js";
import { PLAYBOOKS, type Playbook } from "./playbooks.js";

/** The glossary's rule list without its heading, so it can sit under a skill's own heading. */
const RULES = GLOSSARY.replace(/^# .*\n+/, "").trim();

/** YAML-safe double-quoted scalar. */
const yamlString = (s: string) => JSON.stringify(s);

function skillMarkdown(p: Playbook): string {
  return [
    "---",
    `name: ${p.name}`,
    `description: ${yamlString(p.description)}`,
    "---",
    "",
    `# ${p.title}`,
    "",
    "Every figure you report comes from a Pocket tool result, quoted as given; never compute one yourself.",
    "",
    "## Steps",
    "",
    p.steps,
    "",
    "## Rules",
    "",
    RULES,
    "",
  ].join("\n");
}

/**
 * The skills Pocket publishes over MCP (`io.modelcontextprotocol/skills`), as an in-memory file
 * tree keyed by path under the catalog root (`<skill>/SKILL.md`). Built from TS constants so
 * no Markdown file has to reach `dist/` or the image. Same playbooks as the MCP prompts.
 */
export const SKILL_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.values(PLAYBOOKS).map((p) => [`${p.name}/SKILL.md`, skillMarkdown(p)]),
);
