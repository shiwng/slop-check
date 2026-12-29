import { evaluateGates, loadConfigForRun } from './check-run.js';
import { SlopCheckError } from './git.js';
import { formatJson } from './report.js';
import { runCheck } from './run.js';

const MODES = new Set(['branch', 'staged', 'all', 'stdin']);

export { SlopCheckError };

export function check(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new SlopCheckError('check options must be an object');
  }
  const cwd = options.cwd ?? process.cwd();
  if (typeof cwd !== 'string' || cwd === '') {
    throw new SlopCheckError('cwd must be a folder path');
  }
  const mode = options.mode ?? 'branch';
  if (!MODES.has(mode)) {
    throw new SlopCheckError('mode must be branch, staged, all or stdin');
  }
  const paths = options.paths ?? [];
  if (!Array.isArray(paths) || paths.some((path) => typeof path !== 'string')) {
    throw new SlopCheckError('paths must be a list of strings');
  }
  if (options.base !== undefined && (typeof options.base !== 'string' || options.base === '')) {
    throw new SlopCheckError('base must be a non-empty string');
  }
  if (mode === 'stdin' && options.diffText !== undefined && typeof options.diffText !== 'string') {
    throw new SlopCheckError('diffText must be a string');
  }
  if (options.maxScore !== undefined
      && (!Number.isInteger(options.maxScore) || options.maxScore < 0 || options.maxScore > 100)) {
    throw new SlopCheckError('maxScore must be a whole number from 0 to 100');
  }
  if (options.failOn !== undefined && !['high', 'medium', 'low'].includes(options.failOn)) {
    throw new SlopCheckError('failOn must be high, medium or low');
  }

  const config = loadConfigForRun(cwd, mode);
  if (config.errors.length > 0) {
    throw new SlopCheckError(config.errors.join('\n'));
  }
  const result = runCheck({
    cwd,
    mode,
    ref: options.base,
    paths,
    diffText: options.diffText,
    config,
    untracked: options.untracked ?? true,
    notebooks: options.notebooks ?? true,
    baseline: options.baseline,
    updateBaseline: options.updateBaseline,
    reportUnusedIgnores: options.reportUnusedIgnores,
    ignoreUsed: options.ignoreUsed,
  });
  const maxScore = options.maxScore ?? config.maxScore;
  const failOn = options.failOn ?? config.failOn;
  const { passed } = evaluateGates(result, maxScore, failOn);
  return JSON.parse(formatJson(result, { maxScore, failOn, passed }));
}
