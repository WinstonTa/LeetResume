// Numbered history of one problem: every saved miss and every accept, oldest first. Numbers
// are derived rather than stored, and start again at 1 after each accepted solve.
import { problemDir } from '../contract/paths';
import type { LeetcodeIndex } from '../contract/types';

export interface NumberedAttempt {
  number: number;
  submissionId: string;
  at: number;
  date: string;
  lang: string;
  /** "Accepted", or LeetCode's verdict for a miss. */
  status: string;
  testsPassed?: number;
  testsTotal?: number;
  path?: string;
}

export function numberedAttempts(index: LeetcodeIndex, slug: string): NumberedAttempt[] {
  const all = [
    ...(index.failedAttempts ?? []).filter((a) => a.slug === slug).map((a) => ({ ...a, accepted: false })),
    ...index.activity.filter((a) => a.slug === slug).map((a) => ({ ...a, status: 'Accepted', accepted: true })),
  ].sort((a, b) => a.at - b.at);

  let number = 0;
  return all.map((a) => {
    number += 1;
    const entry: NumberedAttempt = {
      number,
      submissionId: a.submissionId,
      at: a.at,
      date: a.date,
      lang: a.lang,
      status: a.status,
      ...('testsTotal' in a && a.testsTotal !== undefined ? { testsPassed: a.testsPassed, testsTotal: a.testsTotal } : {}),
      ...(a.path ? { path: a.path } : {}),
    };
    if (a.accepted) number = 0;
    return entry;
  });
}

/** The generated table for the problem folder's README, without the markers. */
export function renderAttemptLog(index: LeetcodeIndex, slug: string, frontendId: string): string {
  const dir = `${problemDir(frontendId, slug)}/`;
  const rows = numberedAttempts(index, slug).map((a) => {
    const tests = a.testsTotal !== undefined ? `${a.testsPassed} / ${a.testsTotal}` : '';
    const code = a.path ? `[code](${encodeURI(a.path.slice(dir.length))})` : '';
    const result = a.status === 'Accepted' ? '**Accepted**' : a.status.replace(/[\r\n|]+/g, ' ');
    return `| #${a.number} | ${a.date} | ${result} | ${tests} | ${a.lang} | ${code} |`;
  });
  return [
    '## Attempts',
    '',
    `[Problem on LeetCode](https://leetcode.com/problems/${slug}/)`,
    '',
    '| Attempt | Date | Result | Tests passed | Language | Code |',
    '| ---: | --- | --- | ---: | --- | --- |',
    ...rows,
  ].join('\n');
}
