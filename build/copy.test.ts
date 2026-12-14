import { describe, expect, it } from 'vitest';
import { appCopy, extractCopy, problems, type Copy } from './copy';

const copy = (text: string, kind: Copy['kind'] = 'text'): Copy => ({
  text,
  kind,
  file: 'x.tsx',
  line: 1,
});

describe('problems', () => {
  it('passes plain, short text', () => {
    expect(problems(copy('Nothing spent in March.'))).toEqual([]);
    expect(problems(copy('Couldn’t save. Try again.'))).toEqual([]);
    expect(problems(copy('Import more statements', 'button'))).toEqual([]);
    expect(problems(copy('Categorize with AI', 'button'))).toEqual([]);
    expect(problems(copy('Delete…', 'button'))).toEqual([]);
  });

  it('catches retired words, filler and jargon', () => {
    expect(problems(copy('Filed under Groceries.'))).toEqual(['retired word: say categorize']);
    expect(problems(copy('When you file a transaction'))).toEqual(['retired word: say categorize']);
    expect(problems(copy('Overspent'))).toEqual(['retired word: say Deficit']);
    expect(problems(copy('You can pick several.'))).toEqual(['filler: drop “You can”']);
    expect(problems(copy('Off until you turn it on'))).toEqual(['filler: drop “until you”']);
    expect(problems(copy('Protected from eviction'))).toEqual(['jargon: “eviction”']);
    // A file is still a file.
    expect(problems(copy('Couldn’t open this file. Try choosing it again.'))).toEqual([]);
  });

  it('catches mechanics: abbreviations, punctuation, quotes and number words', () => {
    expect(problems(copy('Search, e.g. daycare'))).toEqual([
      'abbreviation: write “like” or “for example”',
    ]);
    expect(problems(copy('Done!'))).toEqual(['no exclamation marks']);
    expect(problems(copy('Saving...'))).toEqual(['use … not ...']);
    expect(problems(copy("Couldn't save."))).toEqual(['use ’ in contractions']);
    expect(problems(copy('Not an amount: "x"'))).toEqual(['use “ ” for quotes']);
    expect(problems(copy('When two rules match'))).toEqual(['use numerals']);
  });

  it('catches text that explains too much', () => {
    expect(problems(copy('One. Two words. Three more words.'))).toContain('3 sentences: say less');
    expect(
      problems(
        copy(
          'This sentence goes on and on with far more words than anyone needs to read on a small phone screen today.',
        ),
      ),
    ).toEqual(['sentence over 20 words']);
  });

  it('holds buttons and headings to labels: short, sentence case, saying what they do', () => {
    expect(problems(copy('Import More Statements', 'button'))).toEqual([
      'sentence case: “More Statements”',
    ]);
    expect(problems(copy('Set up AI', 'heading'))).toEqual([]);
    expect(problems(copy('Save.', 'button'))).toEqual(['no end punctuation on a button']);
    expect(problems(copy('Yes', 'button'))).toEqual(['button says what it does, not yes or no']);
    expect(problems(copy('Turn this into a new rule', 'button'))).toEqual(['button over 4 words']);
  });
});

describe('extractCopy', () => {
  it('finds what people see, and not code', () => {
    const source = `
      export function Screen({ n }: { n: number }) {
        if (n === 'Escape') throw new Error('Not a safe integer amount');
        const label = 'Spent in March';
        // Not on screen: sent to the model.
        const prompt = 'You categorize bank transactions.';
        return (
          <section className="report muted">
            <h1>Reports</h1>
            <p>Nothing here yet.</p>
            <button type="button" aria-label="Close the sheet">Close {n}</button>
            <input placeholder="Search, like daycare" />
          </section>
        );
      }`;
    expect(extractCopy(source, 'src/app/Screen.tsx').map((c) => [c.kind, c.text])).toEqual([
      ['text', 'Spent in March'],
      ['heading', 'Reports'],
      ['text', 'Nothing here yet.'],
      ['button', 'Close {…}'],
      ['label', 'Close the sheet'],
      ['label', 'Search, like daycare'],
    ]);
  });
});

describe('helper text', () => {
  it('is a muted sentence, allowed only from HELPER_TEXT', () => {
    const source = `
      export const A = ({ n }: { n: number }) => (
        <div>
          <p className="muted small">This should go down as AI learns.</p>
          <p className="muted">Nothing spent in {n}.</p>
          <span className="muted small">Name</span>
          <p className="muted">Archived. <button type="button">Restore</button></p>
        </div>
      );`;
    const found = extractCopy(source, 'src/app/A.tsx');
    expect(found.filter((c) => c.helper).map((c) => c.text)).toEqual([
      'This should go down as AI learns.',
      'Nothing spent in {…}.',
    ]);
    expect(found.flatMap(problems)).toEqual([
      'helper text: only for errors, empty states, privacy, how-to steps and results',
    ]);
  });
});

describe('the app’s text', () => {
  it('follows docs/content-guide.md', () => {
    // Tests run from the repository's root.
    const root = process.cwd();
    const found = appCopy(root).flatMap((c) =>
      problems(c).map((rule) => `${c.file}:${String(c.line)} “${c.text}”: ${rule}`),
    );
    expect(found).toEqual([]);
  });
});
