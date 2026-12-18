import { describe, expect, it } from 'vitest';
import { CSP_DIRECTIVES, cspMetaTag, serializeCsp, type CspDirectives } from './csp';

/**
 * These tests are a tripwire. If one fails, someone loosened the security
 * policy. Do not "fix" the test; write a decision record explaining why the
 * policy must change, and get explicit sign-off first.
 */
const directives: CspDirectives = CSP_DIRECTIVES;
const ALL_SOURCES = Object.values(directives).flat();
/**
 * The only outside addresses allowed, for AI categorizing with your own key: Anthropic's API
 * (decision 0008) and OpenAI's (decision 0034, signed off by the user). Only in connect-src.
 */
const AI_ORIGINS = ['https://api.anthropic.com', 'https://api.openai.com'];

describe('Content Security Policy', () => {
  it('is exactly this policy: any change at all needs a decision record and sign-off', () => {
    // Written out here, not read from csp.ts, so a loosening can't pass unnoticed (decision 0028).
    expect(directives).toEqual({
      'default-src': ["'none'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'img-src': ["'self'"],
      'connect-src': ["'self'", 'https://api.anthropic.com', 'https://api.openai.com'],
      'manifest-src': ["'self'"],
      'worker-src': ["'self'"],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
      'require-trusted-types-for': ["'script'"],
      'trusted-types': ['default'],
    });
  });

  it('denies everything by default', () => {
    expect(directives['default-src']).toEqual(["'none'"]);
  });

  it('only allows network connections to the app’s own origin and the two AI APIs', () => {
    expect(directives['connect-src']).toEqual(["'self'", ...AI_ORIGINS]);
  });

  it('allows the AI APIs nowhere but connect-src', () => {
    for (const [name, sources] of Object.entries(directives)) {
      for (const origin of AI_ORIGINS) {
        if (name !== 'connect-src') expect(sources).not.toContain(origin);
      }
    }
  });

  it('requires Trusted Types, with only the one default policy', () => {
    expect(directives['require-trusted-types-for']).toEqual(["'script'"]);
    expect(directives['trusted-types']).toEqual(['default']);
  });

  it('only runs scripts from the app’s own origin', () => {
    expect(directives['script-src']).toEqual(["'self'"]);
  });

  it('never allows unsafe-inline or unsafe-eval', () => {
    expect(ALL_SOURCES).not.toContain("'unsafe-inline'");
    expect(ALL_SOURCES).not.toContain("'unsafe-eval'");
  });

  it('never allows wildcards or remote schemes, apart from the two AI addresses', () => {
    for (const source of ALL_SOURCES.filter((s) => !AI_ORIGINS.includes(s))) {
      expect(source).not.toContain('*');
      expect(source).not.toMatch(/^(https?|wss?|blob|filesystem|data):/);
      expect(source).not.toMatch(/^[a-z0-9-]+\.[a-z]/i); // bare hostnames
    }
  });

  it('blocks <base> hijacking and form submissions', () => {
    expect(directives['base-uri']).toEqual(["'none'"]);
    expect(directives['form-action']).toEqual(["'none'"]);
  });

  it('serializes into a single meta tag', () => {
    expect(serializeCsp()).toContain(
      "connect-src 'self' https://api.anthropic.com https://api.openai.com;",
    );
    expect(cspMetaTag()).toMatch(
      /^<meta http-equiv="Content-Security-Policy" content="[^"]+" \/>$/,
    );
  });
});
