# Skills

[中文](../skills.md) · English

Skills are workspace-wide `SKILL.md` instruction packs. Install once and every Bot can use them. A skill is not a connector: it holds no external credentials and produces no events.

## Install

In **Settings → Skills**:

- browse popular skills.sh entries sorted by installs by default;
- search the public skills.sh directory;
- or enter `owner/repo`, a GitHub URL, or a skills.sh skill URL, inspect the repository, then install.

Files are written to `<workspace>/skills/<slug>/SKILL.md` and its supporting files; source metadata is stored in `<workspace>/.dudu/skills.json`. Installing or removing a skill rebuilds every Bot session when it next becomes idle, so the new skill list is loaded.

Skill content is passed to the model as instructions. Install only trusted sources. dudu rejects symlinks, path traversal, and skill folders larger than 200 files or 5 MiB, but this is not a security sandbox.

## Built-in skills

dudu ships a few skills inside the binary (sources in `src/skills/<slug>/`, embedded as text at compile time). They are synced into `<workspace>/skills/` on start, so every Bot has them without installing anything.

- The version of each built-in is recorded in `<workspace>/.dudu/skills.json`; upgrading dudu replaces the ones whose content changed and leaves the rest alone.
- Built-in skills cannot be deleted: deleting one disables it (`disabled` in `skills.json`) and the sync skips it; switch it back on in Settings to restore it.
- They share one list and one loading path with installed skills; there is no second mechanism.

## Limits

- Workspace-wide; there is no per-Bot enablement.
- Installed skills have no automatic updates; remove and reinstall when needed. Built-in skills update with dudu.
- Unauthenticated GitHub API limits are low; set `GITHUB_TOKEN` to raise them.
