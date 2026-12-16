// Guards the Chrome Web Store audit: a new permission, host or match pattern must be
// a deliberate change, with its justification updated in docs/store-listing.md.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import pkg from '../package.json';
import { LOGIN_ORIGIN } from '../core/auth/config';

interface ContentScript {
  matches: string[];
  world?: string;
}

const LEETCODE_PAGES = ['https://leetcode.com/problems/*', 'https://leetcode.com/contest/*/problems/*'];

let manifest: Record<string, unknown>;
let scripts: ContentScript[];

beforeAll(async () => {
  vi.stubGlobal('defineContentScript', (definition: ContentScript) => definition);
  const config = (await import('../wxt.config')).default;
  manifest = config.manifest as Record<string, unknown>;
  scripts = [
    (await import('../entrypoints/leetcode-bridge.content')).default as ContentScript,
    (await import('../entrypoints/leetcode-interceptor.content')).default as ContentScript,
  ];
});

describe('extension manifest', () => {
  it('asks only for storage and alarms', () => {
    expect(manifest.permissions).toEqual(['storage', 'alarms']);
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('optional_permissions');
    // Requested only at sign-in, so installing shows no GitHub warning.
    expect(manifest.optional_host_permissions).toEqual([LOGIN_ORIGIN]);
  });

  it('runs content scripts on LeetCode problem pages only', () => {
    for (const script of scripts) expect(script.matches).toEqual(LEETCODE_PAGES);
    expect(scripts.map((s) => s.world)).toEqual([undefined, 'MAIN']);
  });

  it('keeps the description within the store limit', () => {
    expect((manifest.description as string).length).toBeLessThanOrEqual(132);
  });

  it('has a version the Web Store accepts', () => {
    expect(pkg.version).toMatch(/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/);
    expect(pkg.version.split('.').some((part) => part !== '0')).toBe(true);
  });
});
