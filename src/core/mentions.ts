const wordChar = /[a-z0-9_]/i;

/**
 * Resolve `@` mentions against group members by display name or id.
 * A match must not continue into another Latin word, so "@Alpha" never mentions
 * a Bot called "Al"; CJK names still match without a following space.
 */
export function mentionedBotIds(text: string, members: { id: string; name: string }[]): string[] {
  const matched: string[] = [];
  for (const member of members) {
    const candidates = [member.name.trim(), member.id].filter(Boolean);
    if (candidates.some(candidate => hasMention(text, candidate))) matched.push(member.id);
  }
  return matched;
}

function hasMention(text: string, candidate: string): boolean {
  const needle = `@${candidate}`;
  const endsWord = wordChar.test(candidate.at(-1) ?? '');
  let index = text.indexOf(needle);
  while (index >= 0) {
    const previous = index === 0 ? '' : text[index - 1]!;
    const next = text[index + needle.length] ?? '';
    const startsToken = !previous || /\s/.test(previous) || '([{"\'，。、'.includes(previous);
    if (startsToken && !(endsWord && wordChar.test(next))) return true;
    index = text.indexOf(needle, index + 1);
  }
  return false;
}
