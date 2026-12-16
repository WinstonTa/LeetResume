import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generate } from '../scripts/build-validator';

describe('precompiled schema validator', () => {
  it('matches the current schema (run `pnpm validator:build` if this fails)', () => {
    const committed = readFileSync(
      new URL('../core/contract/schema-validator.generated.js', import.meta.url),
      'utf8',
    );
    expect(committed).toBe(generate());
  });

  it('contains no runtime code generation', () => {
    const committed = readFileSync(
      new URL('../core/contract/schema-validator.generated.js', import.meta.url),
      'utf8',
    );
    expect(committed).not.toMatch(/new Function|\beval\(/);
    expect(committed).not.toMatch(/require\(/);
  });
});
