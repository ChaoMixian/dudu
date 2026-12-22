import duduOps from '../skills/dudu-ops/SKILL.md' with { type: 'text' };

export interface BuiltinSkillFile { path: string; content: string }

export interface BuiltinSkill {
  slug: string;
  /** Bump when the content changes: the workspace copy is replaced on the next start. */
  version: number;
  files: BuiltinSkillFile[];
}

/**
 * Skills that ship inside the dudu binary. They are written into `<workspace>/skills`
 * on start, so every Bot sees them without anyone installing them from skills.sh.
 * Users can disable one, never delete it; upgrading dudu replaces its files.
 *
 * Content lives next to this file as Markdown and is imported as text, so it is
 * diffable in the repository and still embedded in the compiled binary.
 */
export const BUILTIN_SKILLS: BuiltinSkill[] = [
  { slug: 'dudu-ops', version: 1, files: [{ path: 'SKILL.md', content: duduOps }] },
];
