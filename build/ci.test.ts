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

  it('never reruns or deploys an older commit over a newer one (audit F4)', () => {
    const retry = readFileSync('.github/workflows/retry.yml', 'utf8');
    // The rerun only happens when no newer push to main has a CI run.
    expect(retry).toContain('HEAD_SHA: ${{ github.event.workflow_run.head_sha }}');
    expect(retry).toContain('gh run list --workflow CI --branch main --event push --limit 1');
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    const deploy = workflow.slice(workflow.indexOf('  deploy:'));
    // Deploys only while its commit is still the tip of main.
    expect(deploy).toContain('repos/$REPO/commits/main');
    expect(deploy.match(/if: steps\.tip\.outputs\.latest == 'true'/g)).toHaveLength(2);
  });

  it('pins every action to a commit (audit F10)', () => {
    for (const file of ['ci.yml', 'retry.yml']) {
      const workflow = readFileSync(`.github/workflows/${file}`, 'utf8');
      for (const line of workflow.match(/^\s*-?\s*uses:.*$/gm) ?? []) {
        expect(line).toMatch(/@[0-9a-f]{40} # v/);
      }
    }
  });

  it('runs no install scripts, and audits everything that ships (audit F10)', () => {
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(workflow).toContain('- run: npm ci --ignore-scripts');
    expect(workflow).not.toMatch(/- run: npm ci$/m);
    expect(workflow).toContain('npm audit --audit-level=high');
    // A cast: package.json is ours.
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      dependencies: Record<string, string>;
    };
    // workbox-window ships in the app, so it's audited as a runtime dependency.
    expect(Object.keys(pkg.dependencies)).toContain('workbox-window');
  });
});
