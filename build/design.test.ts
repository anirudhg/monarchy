import { describe, expect, it } from 'vitest';
import { allowed, cssClasses, designProblems, extractClasses, guideClasses } from './design';

describe('extractClasses', () => {
  it('finds plain, conditional and template classes, and not compared values', () => {
    const source = `
      export const A = ({ on, kind }: { on: boolean; kind: string }) => (
        <div className="card muted">
          <span className={on ? 'tx-amount incoming' : 'tx-amount'} />
          <span className={kind === 'income' ? 'flow-label' : 'flow-label halo'} />
          <rect className={\`flow-box flow-\${kind}\`} />
          <p className={\`trend-axis\${on ? ' ahead' : ''}\`} />
        </div>
      );`;
    expect(extractClasses(source, 'A.tsx').map((c) => c.name)).toEqual([
      'card',
      'muted',
      'tx-amount',
      'incoming',
      'tx-amount',
      'flow-label',
      'flow-label',
      'halo',
      'flow-box',
      'flow-*',
      'trend-axis',
      'ahead',
    ]);
  });
});

describe('cssClasses', () => {
  it('reads selectors, not values or comments', () => {
    const css = `
      /* .old-thing is gone */
      .card p, .group > .nav-row:last-child { margin: 0.5rem; }
      .x { width: 0.5em; }`;
    expect(cssClasses(css).sort()).toEqual(['card', 'group', 'nav-row', 'x']);
  });
});

describe('guideClasses and allowed', () => {
  it('takes backticked names from the Parts section only, with families', () => {
    const guide = `# Guide\n\n## Rules\n\n\`.not-this\`\n\n## Parts\n\n| \`.card\` | \`.flow-*\` |\n\n## After\n\n\`.nor-this\``;
    const parts = guideClasses(guide);
    expect([...parts]).toEqual(['card', 'flow-*']);
    expect(allowed('card', parts)).toBe(true);
    expect(allowed('flow-box', parts)).toBe(true);
    expect(allowed('flow-*', parts)).toBe(true);
    expect(allowed('not-this', parts)).toBe(false);
  });
});

describe('the app’s styles', () => {
  it('use only the parts in docs/design-guide.md', () => {
    // Tests run from the repository's root.
    expect(designProblems(process.cwd())).toEqual([]);
  });
});
