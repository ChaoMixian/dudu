// Bun imports these as text (`with { type: 'text' }`) and embeds them in the compiled binary.
declare module '*.md' {
  const content: string;
  export default content;
}
