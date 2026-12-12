import { describe, expect, it } from 'vitest';
import { installTrustedTypesPolicy, isServiceWorkerUrl } from './trustedTypes';

const PAGE = 'https://anirudhg.github.io/monarchy/';

describe('isServiceWorkerUrl', () => {
  it('lets only the app’s own service worker through', () => {
    expect(isServiceWorkerUrl('/monarchy/sw.js', PAGE, '/monarchy/')).toBe(true);
    expect(isServiceWorkerUrl('sw.js', PAGE, '/monarchy/')).toBe(true);
    expect(isServiceWorkerUrl('/monarchy/evil.js', PAGE, '/monarchy/')).toBe(false);
    expect(isServiceWorkerUrl('/other/sw.js', PAGE, '/monarchy/')).toBe(false);
    expect(isServiceWorkerUrl('https://example.com/monarchy/sw.js', PAGE, '/monarchy/')).toBe(
      false,
    );
    expect(isServiceWorkerUrl('data:text/javascript,alert(1)', PAGE, '/monarchy/')).toBe(false);
  });
});

describe('installTrustedTypesPolicy', () => {
  it('creates the one default policy, which refuses HTML and scripts', () => {
    type Rules = Partial<Record<string, (input: string) => string | null>>;
    let name = '';
    let rules: Rules = {};
    installTrustedTypesPolicy(
      {
        trustedTypes: {
          createPolicy: (n: string, r: Rules) => {
            name = n;
            rules = r;
          },
        },
      },
      PAGE,
      '/monarchy/',
    );
    expect(name).toBe('default');
    expect(rules['createScriptURL']?.('/monarchy/sw.js')).toBe('/monarchy/sw.js');
    expect(rules['createScriptURL']?.('/monarchy/evil.js')).toBeNull();
    expect(rules['createHTML']).toBeUndefined();
    expect(rules['createScript']).toBeUndefined();
  });

  it('does nothing in browsers without Trusted Types', () => {
    expect(() => {
      installTrustedTypesPolicy({}, PAGE, '/monarchy/');
    }).not.toThrow();
  });
});
