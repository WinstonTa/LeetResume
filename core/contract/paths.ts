// LeetCode language slug -> file extension. Unknown slugs fall back to "txt" so a
// new language never blocks a sync. Dialects that share an extension (python and
// python3, the SQL flavours) share a file: a problem is only ever solved in one
// of them, and a re-solve is meant to replace the earlier file.
const EXTENSIONS: Record<string, string> = {
  python: 'py',
  python3: 'py',
  pythondata: 'py',
  cpp: 'cpp',
  c: 'c',
  java: 'java',
  csharp: 'cs',
  javascript: 'js',
  typescript: 'ts',
  golang: 'go',
  rust: 'rs',
  kotlin: 'kt',
  swift: 'swift',
  ruby: 'rb',
  scala: 'scala',
  php: 'php',
  dart: 'dart',
  racket: 'rkt',
  erlang: 'erl',
  elixir: 'ex',
  mysql: 'sql',
  mssql: 'sql',
  oraclesql: 'sql',
  postgresql: 'sql',
  bash: 'sh',
};

export function extensionFor(lang: string): string {
  return EXTENSIONS[lang] ?? 'txt';
}

/**
 * Folder for a problem. Numeric ids are zero-padded so GitHub lists them in
 * order (0001-two-sum); non-numeric ids (e.g. "LCP 01") are slugified. The
 * folder name is cosmetic: identity is always the slug.
 */
export function problemDir(frontendId: string, slug: string): string {
  const prefix = /^\d+$/.test(frontendId)
    ? frontendId.padStart(4, '0')
    : frontendId
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
  return prefix ? `problems/${prefix}-${slug}` : `problems/${slug}`;
}

export function solutionPath(frontendId: string, slug: string, lang: string): string {
  return `${problemDir(frontendId, slug)}/solution.${extensionFor(lang)}`;
}

/** One attempt's own copy of its code, so a later solve of the same problem cannot overwrite it. */
export function attemptPath(frontendId: string, slug: string, lang: string, submissionId: string): string {
  const name = submissionId.replace(/[^A-Za-z0-9_-]+/g, '-');
  return `${problemDir(frontendId, slug)}/attempts/${name}.${extensionFor(lang)}`;
}
