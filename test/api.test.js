import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, SlopCheckError } from '@tisankan/slop-check';
import { commitFile, git, makeRepo, makeTempDir } from './helpers.js';

test('check() returns the JSON report for a temporary repository (#387)', (t) => {
  const dir = makeRepo(t);
  commitFile(dir, 'b.js', 'try {\n  run();\n} catch (e) {}\n');
  const result = check({ cwd: dir, mode: 'all' });
  assert.equal(result.score, 25);
  assert.equal(result.files, 2);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].rule, 'empty-catch');
  assert.equal(result.findings[0].severity, 'high');
  assert.equal(result.maxScore, null);
  assert.equal(result.failOn, null);
  assert.equal(result.passed, true);
});

test('check() applies config gates and throws on a broken config (#387)', (t) => {
  const dir = makeRepo(t);
  commitFile(dir, 'b.js', 'try {\n  run();\n} catch (e) {}\n');
  commitFile(dir, '.slopcheckrc.json', '{ "maxScore": 0, "failOn": "high" }');
  const result = check({ cwd: dir, mode: 'all' });
  assert.equal(result.maxScore, 0);
  assert.equal(result.failOn, 'high');
  assert.equal(result.passed, false);
  assert.equal(result.score, 25);

  commitFile(dir, '.slopcheckrc.json', '{ "maxScore": "0" }');
  assert.throws(
    () => check({ cwd: dir, mode: 'all' }),
    (error) => error instanceof SlopCheckError && /maxScore/.test(error.message),
  );
});

test('check() validates options and supports staged and stdin modes (#387)', (t) => {
  const dir = makeRepo(t);
  writeFileSync(join(dir, 'a.js'), 'debugger;\n');
  git(dir, 'add', 'a.js');
  const staged = check({ cwd: dir, mode: 'staged' });
  assert.equal(staged.findings.length, 1);
  assert.equal(staged.findings[0].rule, 'debug-leftover');

  const outside = makeTempDir(t, 'slop-check-api-stdin-');
  const diff = '--- a/a.js\n+++ b/a.js\n@@ -0,0 +1 @@\n+debugger;\n';
  const stdin = check({ cwd: outside, mode: 'stdin', diffText: diff });
  assert.equal(stdin.findings.length, 1);
  assert.equal(stdin.findings[0].rule, 'debug-leftover');

  assert.throws(() => check({ cwd: dir, mode: 'nope' }), SlopCheckError);
  assert.throws(() => check({ cwd: dir, mode: 'all', paths: 'a.js' }), SlopCheckError);
  assert.throws(() => check({ cwd: dir, mode: 'all', maxScore: 101 }), SlopCheckError);
  assert.throws(() => check({ cwd: dir, mode: 'all', failOn: 'nope' }), SlopCheckError);
});
