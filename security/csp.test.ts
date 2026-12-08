import { describe, expect, it } from 'vitest';
import { CSP_DIRECTIVES, cspMetaTag, serializeCsp, type CspDirectives } from './csp';

/**
 * These tests are a tripwire. If one fails, someone loosened the security
 * policy. Do not "fix" the test; write a decision record explaining why the
 * policy must change, and get explicit sign-off first.
 */
const directives: CspDirectives = CSP_DIRECTIVES;
const ALL_SOURCES = Object.values(directives).flat();

describe('Content Security Policy', () => {
  it('denies everything by default', () => {
    expect(directives['default-src']).toEqual(["'none'"]);
  });

  it('only allows network connections to the app’s own origin', () => {
    expect(directives['connect-src']).toEqual(["'self'"]);
  });

  it('only runs scripts from the app’s own origin', () => {
    expect(directives['script-src']).toEqual(["'self'"]);
  });

  it('never allows unsafe-inline or unsafe-eval', () => {
    expect(ALL_SOURCES).not.toContain("'unsafe-inline'");
    expect(ALL_SOURCES).not.toContain("'unsafe-eval'");
  });

  it('never allows wildcards or remote schemes', () => {
    for (const source of ALL_SOURCES) {
      expect(source).not.toContain('*');
      expect(source).not.toMatch(/^(https?|wss?|blob|filesystem):/);
      expect(source).not.toMatch(/^[a-z0-9-]+\.[a-z]/i); // bare hostnames
    }
  });

  it('blocks <base> hijacking and form submissions', () => {
    expect(directives['base-uri']).toEqual(["'none'"]);
    expect(directives['form-action']).toEqual(["'none'"]);
  });

  it('serializes into a single meta tag', () => {
    expect(serializeCsp()).toContain("connect-src 'self'");
    expect(cspMetaTag()).toMatch(
      /^<meta http-equiv="Content-Security-Policy" content="[^"]+" \/>$/,
    );
  });
});
