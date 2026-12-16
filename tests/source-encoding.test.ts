import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const DIRS = ['core', 'entrypoints', 'ui', 'scripts', 'tests', 'schema'];
const EXT = /\.(ts|js|html|css|json|md)$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : EXT.test(name) ? [full] : [];
  });
}

// The bundler rejects invalid UTF-8, but unit tests do not notice; a Windows code page
// can silently corrupt "…" or "·" when a file is rewritten.
describe('source files', () => {
  it('are all valid UTF-8', () => {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const bad = DIRS.flatMap((d) => files(path.join(ROOT, d))).filter((f) => {
      try {
        decoder.decode(readFileSync(f));
        return false;
      } catch {
        return true;
      }
    });
    expect(bad.map((f) => path.relative(ROOT, f))).toEqual([]);
  });
});
