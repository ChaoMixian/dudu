import duduOps from '../skills/dudu-ops/SKILL.md' with { type: 'text' };
import openuiSyntax from '../skills/openui/reference/syntax.md' with { type: 'text' };
import openuiTypes from '../skills/openui/reference/types.md' with { type: 'text' };
import openuiLayout from '../skills/openui/reference/layout.md' with { type: 'text' };
import openuiText from '../skills/openui/reference/text.md' with { type: 'text' };
import openuiInputs from '../skills/openui/reference/inputs.md' with { type: 'text' };
import openuiMedia from '../skills/openui/reference/media.md' with { type: 'text' };
import openuiPlay from '../skills/openui/reference/play.md' with { type: 'text' };
import openuiDrawing from '../skills/openui/reference/drawing.md' with { type: 'text' };
import openuiFunctions from '../skills/openui/reference/functions.md' with { type: 'text' };
import openuiActions from '../skills/openui/reference/actions.md' with { type: 'text' };
import openuiRules from '../skills/openui/reference/rules.md' with { type: 'text' };
import openuiSkill from '../skills/openui/SKILL.md' with { type: 'text' };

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
  {
    slug: 'openui',
    version: 1,
    files: [
      { path: 'SKILL.md', content: openuiSkill },
      { path: 'reference/syntax.md', content: openuiSyntax },
      { path: 'reference/types.md', content: openuiTypes },
      { path: 'reference/layout.md', content: openuiLayout },
      { path: 'reference/text.md', content: openuiText },
      { path: 'reference/inputs.md', content: openuiInputs },
      { path: 'reference/media.md', content: openuiMedia },
      { path: 'reference/play.md', content: openuiPlay },
      { path: 'reference/drawing.md', content: openuiDrawing },
      { path: 'reference/functions.md', content: openuiFunctions },
      { path: 'reference/actions.md', content: openuiActions },
      { path: 'reference/rules.md', content: openuiRules },
    ],
  },
];
