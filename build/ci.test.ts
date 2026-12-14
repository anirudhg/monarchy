import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('CI', () => {
  it('runs in the Playwright image that matches the Playwright the tests use', () => {
    // Tests run from the repository's root.
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    // A cast: package.json is ours, and has devDependencies.
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      devDependencies: Record<string, string>;
    };
    const image = /mcr\.microsoft\.com\/playwright:v([\d.]+)-\w+@sha256:[0-9a-f]{64}/.exec(
      workflow,
    );
    expect(image?.[1]).toBe(pkg.devDependencies['@playwright/test']);
  });

  it('fails a stalled run fast: a normal run takes about 2 minutes', () => {
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    const check = workflow.slice(workflow.indexOf('  check:'), workflow.indexOf('  deploy:'));
    expect(/timeout-minutes: (\d+)/.exec(check)?.[1]).toBe('8');
  });

  it('reruns a stalled push once, and can do nothing else', () => {
    const retry = readFileSync('.github/workflows/retry.yml', 'utf8');
    // Runs after CI, only for a first attempt on a push that was cancelled (a stall), not a
    // failed test.
    expect(retry).toContain('workflows: [CI]');
    expect(retry).toContain("github.event.workflow_run.conclusion == 'cancelled'");
    expect(retry).toContain("github.event.workflow_run.event == 'push'");
    expect(retry).toContain('github.event.workflow_run.run_attempt == 1');
    // Its token can only rerun runs. No other code runs: no actions, no checkout.
    expect(retry.match(/^\s+[a-z-]+: (?:read|write|none)$/gm)?.map((p) => p.trim())).toEqual([
      'actions: write',
    ]);
    expect(retry).not.toMatch(/^\s*-?\s*uses:/m);
    expect(retry).toContain('gh run rerun "$RUN_ID"');
  });
});
