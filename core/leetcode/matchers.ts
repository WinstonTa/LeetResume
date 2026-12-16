// URL recognition. Tolerant on purpose: LeetCode already moved the check endpoint
// once (/check/ -> /v2/check/), so any /vN/ segment is accepted.

const SUBMIT_RE = /\/problems\/([a-z0-9-]+)\/submit\/?(?:[?#].*)?$/i;
const CHECK_RE = /\/submissions\/detail\/(\d+)\/(?:v\d+\/)?check\/?(?:[?#].*)?$/i;
const PROBLEM_PATH_RE = /\/problems\/([a-z0-9-]+)(?:\/|$)/i;

/** `POST /problems/<slug>/submit/` (not Run, which uses interpret_solution). */
export function parseSubmitUrl(url: string): { slug: string } | null {
  const m = SUBMIT_RE.exec(url);
  return m ? { slug: m[1]!.toLowerCase() } : null;
}

/** `GET /submissions/detail/<id>/[vN/]check/`. */
export function parseCheckUrl(url: string): { submissionId: string } | null {
  const m = CHECK_RE.exec(url);
  return m ? { submissionId: m[1]! } : null;
}

/** Problem slug from a page path such as /problems/two-sum/description/ or a contest path. */
export function slugFromPath(pathname: string): string | null {
  const m = PROBLEM_PATH_RE.exec(pathname);
  return m ? m[1]!.toLowerCase() : null;
}
