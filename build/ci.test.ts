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
});
