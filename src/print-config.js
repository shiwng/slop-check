// Explains why a file is or is not checked, and which rules apply to it (#385).

import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { ignoredRulesForFile, markerContext } from './check.js';
import { CONFIG_FILE, enabledRules, ignoreReason, matchGlob, warnRules } from './config.js';
import { generatedHeaderReason } from './generated.js';
import { linguistIgnoredAttribute, MAX_FILE_BYTES, SlopCheckError } from './git.js';
import { getExtension, getLanguage, getRuleExtension, isExampleFile, isFixtureFile, isTestFile, unreadTypeReason } from './languages.js';
import { readNotebook } from './notebooks.js';
import { RULES } from './rules.js';

const HEADER_LINES = 40;

function physicalPath(path) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function ignoreMessage(reason, configName) {
  if (reason.source === 'built-in') {
    return `"${reason.pattern}" in the built-in ignore list`;
  }
  if (reason.source === 'cli') {
    return `"${reason.pattern}" from --ignore`;
  }
  return `"${reason.pattern}" in ignore of ${configName}`;
}

function ruleSource(config, ruleId, path, configName) {
  if (config.onlyRules?.length) {
    return '--rule';
  }
  let overrideSource = null;
  for (const [index, override] of (config.overrides ?? []).entries()) {
    if (!override.files.some((pattern) => matchGlob(pattern, path))) {
      continue;
    }
    if (Object.hasOwn(override.rules, ruleId)) {
      overrideSource = `overrides[${index}]`;
    }
  }
  if (overrideSource) {
    return overrideSource;
  }
  return Object.hasOwn(config.rules, ruleId) ? `rules in ${configName}` : null;
}

function ruleRows(config, rel, rulePath, fileIgnored, configName) {
  const enabled = enabledRules(config, rel);
  const warned = warnRules(config, rel);
  const language = getLanguage(rulePath);
  const info = {
    path: rulePath,
    style: language?.style ?? 'text',
    extension: getRuleExtension(rulePath),
    isTest: isTestFile(rulePath),
    isFixture: isFixtureFile(rulePath),
    isExample: isExampleFile(rulePath),
  };
  const ignored = fileIgnored && fileIgnored !== 'all' ? fileIgnored : null;
  const rows = [];
  for (const rule of RULES) {
    let state;
    let source = ruleSource(config, rule.id, rel, configName);
    if (ignored?.has(rule.id)) {
      state = 'off';
      source = 'slop-check-ignore-file';
    } else if (warned.has(rule.id)) {
      state = 'warn';
    } else if (enabled.has(rule.id)) {
      state = 'on';
    } else {
      state = 'off';
    }
    const details = [];
    if (source) {
      details.push(source);
    }
    if (state !== 'off' && (rule.scope !== 'line' || !rule.appliesTo(info))) {
      details.push('does not run on this kind of file');
    }
    rows.push(`${state.padEnd(5)}${rule.id.padEnd(24)}${details.join('  ')}`.trimEnd());
  }
  return rows;
}

export function printConfig(inputPath, options) {
  const { config, configName = CONFIG_FILE, root, cwd = root } = options;
  const rootReal = physicalPath(root);
  const cwdReal = physicalPath(cwd);
  const absolute = resolve(cwdReal, inputPath);
  let real = absolute;
  try {
    real = realpathSync(absolute);
  } catch {
    // The file may be missing; the relative name still lets the error name it.
  }
  const rel = relative(rootReal, real).split(sep).join('/');
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new SlopCheckError(`"${inputPath}" is outside the repository`);
  }

  let stats;
  try {
    stats = statSync(absolute);
  } catch {
    throw new SlopCheckError(`${rel} does not exist`);
  }
  if (stats.isDirectory()) {
    throw new SlopCheckError(`${rel} is a directory`);
  }

  const ignored = ignoreReason(rel, config);
  if (ignored) {
    return `${rel} is not checked: ${ignoreMessage(ignored, configName)}\n`;
  }
  const unread = unreadTypeReason(rel);
  if (unread) {
    return `${rel} is not checked: ${unread}\n`;
  }
  if (stats.size > MAX_FILE_BYTES) {
    return `${rel} is not checked: larger than 1 MiB\n`;
  }
  const attribute = linguistIgnoredAttribute(rootReal, rel);
  if (attribute) {
    return `${rel} is not checked: .gitattributes marks it ${attribute}\n`;
  }

  const lines = readFileSync(absolute, 'utf8').split('\n').map((text, index) => ({
    number: index + 1,
    text: text.replace(/\r$/, ''),
  }));
  const notebookFile = getExtension(rel) === 'ipynb';
  let rulePath = rel;
  let markerLines = lines;
  let fileIgnored;
  if (notebookFile) {
    const notebook = readNotebook(rel, lines);
    if (notebook.warning) {
      return `${rel} is not checked: ${notebook.warning.slice(rel.length + 2)}\n`;
    }
    markerLines = notebook.files.flatMap((cell) => cell.lines);
    rulePath = notebook.files[0]?.path ?? rel;
    fileIgnored = ignoredRulesForFile(markerLines);
  } else {
    const language = getLanguage(rel);
    const generated = generatedHeaderReason(rel, lines.slice(0, HEADER_LINES), language.style);
    if (generated) {
      return `${rel} is not checked: ${generated}\n`;
    }
    const markers = markerContext(rel, lines);
    markerLines = markers.lines;
    fileIgnored = ignoredRulesForFile(markerLines);
  }
  if (fileIgnored === 'all') {
    return `${rel} is not checked: slop-check-ignore-file marker\n`;
  }

  const displayType = getRuleExtension(rel) || getExtension(rel) || 'file';
  const rows = ruleRows(config, rel, rulePath, fileIgnored, configName);
  return `${rel} is checked as ${displayType}\n${rows.join('\n')}\n`;
}
