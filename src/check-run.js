import { loadConfig } from './config.js';
import { findRepoRoot } from './git.js';

export const SEVERITY_RANK = { low: 1, medium: 2, high: 3 };

export function worstSeverity(findings) {
  let worst = null;
  for (const finding of findings) {
    if (finding.level === 'warn') continue;
    const level = finding.weight >= 5 ? 'high' : finding.weight >= 3 ? 'medium' : 'low';
    if (worst === null || SEVERITY_RANK[level] > SEVERITY_RANK[worst]) {
      worst = level;
    }
  }
  return worst;
}

export function evaluateGates(result, maxScore, failOn) {
  const worst = worstSeverity(result.findings);
  const failOnHit = failOn !== null && worst !== null && SEVERITY_RANK[worst] >= SEVERITY_RANK[failOn];
  const scoreLimitHit = maxScore !== null && result.score > maxScore;
  return { worst, failOnHit, scoreLimitHit, passed: !scoreLimitHit && !failOnHit };
}

export function loadConfigForRun(cwd, mode) {
  if (mode === 'stdin' || mode === 'commit-msg') {
    try {
      return loadConfig(findRepoRoot(cwd));
    } catch {
      return loadConfig(cwd);
    }
  }
  return loadConfig(findRepoRoot(cwd));
}
