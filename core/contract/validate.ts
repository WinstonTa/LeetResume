// Precompiled from the JSON Schema by `pnpm validator:build`. ajv's runtime
// compiler uses `new Function`, which Manifest V3 extensions may not do.
import validateSchemaRaw from './schema-validator.generated.js';
import { isValidTimeZone, localDate } from './dates';
import type { LeetcodeIndex } from './types';

const validateSchema = validateSchemaRaw as unknown as ((data: unknown) => data is LeetcodeIndex) & {
  errors?: { instancePath: string; message?: string }[] | null;
};

export type ValidationResult =
  | { ok: true; index: LeetcodeIndex }
  | { ok: false; errors: string[] };

/**
 * Validates untrusted JSON against the contract: first the structural JSON
 * Schema, then the cross-field rules a schema cannot express (activity must
 * reference known problems, be chronological, and carry the correct local date).
 */
export function validateIndex(data: unknown): ValidationResult {
  if (!validateSchema(data)) {
    const errors = (validateSchema.errors ?? []).map(
      (e) => `${e.instancePath || '/'} ${e.message ?? 'is invalid'}`,
    );
    return { ok: false, errors };
  }

  const index = data;
  const errors: string[] = [];
  const tzOk = isValidTimeZone(index.timezone);
  if (!tzOk) errors.push(`timezone: "${index.timezone}" is not a valid IANA zone`);

  const seenSubmissions = new Set<string>();
  let previousAt = -Infinity;

  index.activity.forEach((entry, i) => {
    const where = `activity[${i}]`;
    const problem = index.problems[entry.slug];
    if (!problem) {
      errors.push(`${where}: slug "${entry.slug}" has no entry in problems`);
    } else if (!(entry.lang in problem.solutions)) {
      errors.push(`${where}: lang "${entry.lang}" is missing from problems["${entry.slug}"].solutions`);
    }
    if (seenSubmissions.has(entry.submissionId)) {
      errors.push(`${where}: duplicate submissionId "${entry.submissionId}"`);
    }
    seenSubmissions.add(entry.submissionId);
    if (entry.at < previousAt) {
      errors.push(`${where}: not in chronological order`);
    }
    previousAt = Math.max(previousAt, entry.at);
    if (tzOk) {
      const expected = localDate(entry.at, index.timezone);
      if (expected !== entry.date) {
        errors.push(`${where}: date "${entry.date}" does not match ${expected} in ${index.timezone}`);
      }
    }
  });

  let previousMissAt = -Infinity;
  (index.failedAttempts ?? []).forEach((entry, i) => {
    const where = `failedAttempts[${i}]`;
    if (seenSubmissions.has(entry.submissionId)) errors.push(`${where}: duplicate submissionId "${entry.submissionId}"`);
    seenSubmissions.add(entry.submissionId);
    if (entry.at < previousMissAt) errors.push(`${where}: not in chronological order`);
    previousMissAt = Math.max(previousMissAt, entry.at);
    if (tzOk && localDate(entry.at, index.timezone) !== entry.date) {
      errors.push(`${where}: date "${entry.date}" does not match ${localDate(entry.at, index.timezone)} in ${index.timezone}`);
    }
  });

  return errors.length ? { ok: false, errors } : { ok: true, index };
}
