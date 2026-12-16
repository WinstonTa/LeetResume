import { describe, expect, it } from 'vitest';
import { parseCheckUrl, parseSubmitUrl, slugFromPath } from '../core/leetcode/matchers';

describe('parseSubmitUrl', () => {
  it.each([
    ['https://leetcode.com/problems/two-sum/submit/', 'two-sum'],
    ['/problems/valid-parentheses/submit/', 'valid-parentheses'],
    ['/problems/two-sum/submit', 'two-sum'],
    ['/problems/two-sum/submit/?x=1', 'two-sum'],
    ['/contest/weekly-contest-400/problems/two-sum/submit/', 'two-sum'],
    ['/problems/Two-Sum/submit/', 'two-sum'],
    ['/problems/3sum/submit/', '3sum'],
  ])('accepts %s', (url, slug) => {
    expect(parseSubmitUrl(url)).toEqual({ slug });
  });

  it.each([
    '/problems/two-sum/interpret_solution/',
    '/problems/two-sum/submit/extra',
    '/problems/two-sum/',
    '/graphql/',
    '',
  ])('rejects %j (Run and unrelated calls must not count as submissions)', (url) => {
    expect(parseSubmitUrl(url)).toBeNull();
  });
});

describe('parseCheckUrl', () => {
  it.each([
    ['https://leetcode.com/submissions/detail/2217703584/v2/check/', '2217703584'],
    ['/submissions/detail/2217703584/check/', '2217703584'], // the pre-v2 URL
    ['/submissions/detail/1/v3/check/', '1'], // a future version still matches
    ['/submissions/detail/99/v2/check/?x=1', '99'],
    ['/submissions/detail/99/v2/check', '99'],
  ])('accepts %s', (url, submissionId) => {
    expect(parseCheckUrl(url)).toEqual({ submissionId });
  });

  it.each([
    '/submissions/detail/abc/check/',
    '/submissions/detail/123/',
    '/submissions/detail/123/check/extra',
    '/submissions/detail/123/checkpoint/',
    '/problems/two-sum/submit/',
    '',
  ])('rejects %j', (url) => {
    expect(parseCheckUrl(url)).toBeNull();
  });
});

describe('slugFromPath', () => {
  it.each([
    ['/problems/two-sum/', 'two-sum'],
    ['/problems/two-sum/description/', 'two-sum'],
    ['/problems/two-sum', 'two-sum'],
    ['/contest/weekly-contest-400/problems/two-sum/', 'two-sum'],
  ])('%s -> %s', (p, slug) => {
    expect(slugFromPath(p)).toBe(slug);
  });

  it('returns null off problem pages', () => {
    expect(slugFromPath('/problemset/')).toBeNull();
    expect(slugFromPath('/')).toBeNull();
  });
});
