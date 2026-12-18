import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { classTokens } from './design';

/**
 * The copy check: finds the text the app shows and holds it to docs/content-guide.md.
 * The guide says why each rule is here; this file has the word lists.
 */

/** A piece of text the app can show, and where it comes from. */
export interface Copy {
  /** With `{…}` where something is filled in at run time. */
  text: string;
  /** Buttons and headings get the rules for labels as well. */
  kind: 'button' | 'heading' | 'label' | 'text';
  file: string;
  line: number;
  /** A muted sentence: helper text, allowed only from `HELPER_TEXT`. */
  helper?: boolean;
}

export interface Problem {
  copy: Copy;
  rule: string;
}

// ---------------------------------------------------------------------------------------------
// The rules

/** Words this app retired, with what replaced them. The user's own names win. */
export const RETIRED: readonly (readonly [RegExp, string])[] = [
  [/\bfiled\b|\bfiling\b|\bhand-filed\b|\bfiles? (?:a|it|them|matching)\b/i, 'say categorize'],
  [/\boverspent\b/i, 'say Deficit'],
  [/\bfrom savings\b/i, 'say Deficit'],
  [/\bhome services\b/i, 'say Home Maintenance'],
  [/\bclick/i, 'say tap'],
  [/\bsubmit\b/i, 'say what it does'],
  // The rule sheet's Money field: In or out, In, Out.
  [/\bEither\b/, 'say In or out'],
  [/\bRSU Income\b/, 'say Equity'],
  // The filter's tag sections, named by the user (Dec 2026).
  [/\b(?:Only with|Leave out)\b(?! \(tags\))/, 'say Only with (tags) or Leave out (tags)'],
];

/** Filler, hedges and phrases that sound like a chatbot, not a product. */
export const FILLER: readonly RegExp[] = [
  /\bsimply\b/i,
  /\beasily\b/i,
  /\bseamless(?:ly)?\b/i,
  /\beffortless(?:ly)?\b/i,
  /\bmagic(?:al)?\b/i,
  /\bpowerful\b/i,
  /\bleverage\b/i,
  /\butilize\b/i,
  /\bsuccessfully\b/i,
  /\bin order to\b/i,
  /\ballows? you to\b/i,
  /\bfeel free\b/i,
  /\bdon[’']t worry\b/i,
  /\boops\b/i,
  /\bplease\b/i,
  /\byou can\b/i,
  /\buntil you\b/i,
  /^(?:note|tip|hint):/i,
];

/** Words people outside software don't use. */
export const JARGON: readonly RegExp[] = [
  /\beviction\b/i,
  /\binvalid\b/i,
  /\berror occurred\b/i,
  /\bfunctionality\b/i,
  /\bminor units\b/i,
];

/** Capitalized words a heading or button may have after its first word. */
export const PROPER_NOUNS = new Set([
  'AI',
  'API',
  'Amex',
  'Anthropic',
  'CSV',
  'Chase',
  'ChatGPT',
  'Claude',
  'Console',
  'Haiku',
  'Fargo',
  'Home',
  'Monarchy',
  'OpenAI',
  'Safari',
  'Screen',
  'Wells',
]);

/**
 * The only muted sentences the app may show (docs/design-guide.md, rule 7), each with why.
 * `{…}` stands for what's filled in at run time.
 */
export const HELPER_TEXT: ReadonlyMap<
  string,
  'error' | 'warning' | 'empty' | 'privacy' | 'how-to' | 'result'
> = new Map([
  ['Only merchant names and categories are sent to AI, using your own key.', 'privacy'],
  [
    'OpenAI’s GPT-6 Luna model categorizes new merchants. It sees only merchant names and categories.',
    'privacy',
  ],
  [
    'ChatGPT Pro and Business include API credits: claim them in Billing. Or buy $5, and turn off auto-reload.',
    'how-to',
  ],
  ['Call it Monarchy, and set a $3 monthly spend limit on it.', 'how-to'],
  [
    'Anthropic’s Haiku model categorizes new merchants. It sees only merchant names and categories.',
    'privacy',
  ],
  ['Your key stays on this phone.', 'privacy'],
  ['$3 covers hundreds of imports. Turn off auto-reload.', 'how-to'],
  ['Make a workspace called Monarchy and give it a limit.', 'how-to'],
  [
    'Call it Monarchy, and put it in the Monarchy workspace if you made one. If you see a screen about identity federation, choose Continue with an API key.',
    'how-to',
  ],
  [
    'Choose CSV exports from your bank, as many as you like. Overlapping files are fine: nothing is counted twice.',
    'how-to',
  ],
  [
    'Safari may clear your data, and data in Safari stays in Safari. Add it before you import.',
    'warning',
  ],
  ['Scroll down if it’s not there. Leave Open as Web App on.', 'how-to'],
  ['The browser may clear your data. Installed, it keeps it.', 'warning'],
  [
    'Download CSV files from your bank’s website, ideally the last 2 years. Bank apps don’t make them.',
    'how-to',
  ],
  [
    'Choose Spreadsheet (Excel, CSV). Each file holds up to 1,000 transactions, so download a year at a time.',
    'how-to',
  ],
  ['Choose Comma delimited. Pick the longest range it offers.', 'how-to'],
  [
    'The first time, Monarchy asks which column is the date, the amount and the description.',
    'how-to',
  ],
  ['Safari saves downloads in Files, under Downloads.', 'how-to'],
  ['You categorized {…} of them by hand.', 'warning'],
  ['Keep Monarchy open until it’s done. Other tabs are fine.', 'warning'],
  ['{…} left uncategorized: AI wasn’t sure.', 'result'],
  ['{…} more from your bank’s categories.', 'result'],
  ['Its category is archived too; restore that to see it.', 'warning'],
  ['No matches. Pick from the list below.', 'empty'],
  ['No transactions here yet.', 'empty'],
  ['Skipped {…} already imported.', 'result'],
  ['Nothing here yet. Import statements to see where your money goes.', 'empty'],
  ['Nothing spent in {…}.', 'empty'],
  ['Nothing came in or went out in {…}.', 'empty'],
  ['Nothing recurring yet.', 'empty'],
  ['No rules yet. Categorize a transaction to make one from it.', 'empty'],
  ['Nothing here yet. Imported transactions will show up here.', 'empty'],
  ['No transactions match.', 'empty'],
  ['No paychecks yet. Add one from a pay stub to see gross pay and taxes in reports.', 'empty'],
  ['No deposits yet. Import a checking statement with a paycheck in it.', 'empty'],
  // Paycheck set-up and check-ins: a how-to, a step per page (decision 0029).
  ['Add each tax on the stub, like federal, state, Social Security and Medicare.', 'how-to'],
  ['Add each 401(k) line, Roth included, or leave it empty.', 'how-to'],
  ['Add your HSA contribution, or leave it empty.', 'how-to'],
  ['Add your ESPP contribution and subtract any refund, or leave it empty.', 'how-to'],
  [
    'Add each tax’s year-to-date amount, like federal, state, Social Security and Medicare.',
    'how-to',
  ],
  ['Add each 401(k) line’s year-to-date amount, or leave it empty.', 'how-to'],
  ['Add your HSA year-to-date amount, or leave it empty.', 'how-to'],
  ['Add your ESPP year-to-date amount and subtract any refund, or leave it empty.', 'how-to'],
  ['The stock line, like Restrictive or RSU, and its offset. Or leave both empty.', 'how-to'],
  ['Spread over {…} {…}.', 'result'],
  ['Your paychecks already match the stub.', 'result'],
]);

const NUMBER_WORDS = /\b(?:two|three|four|five|six|seven|eight|nine|ten)\b/i;
const GENERIC_BUTTONS = new Set(['yes', 'no', 'submit', 'click here', 'okay']);
const MAX_BUTTON_WORDS = 4;
const MAX_HEADING_WORDS = 5;
const MAX_SENTENCE_WORDS = 20;
const MAX_SENTENCES = 2;

const words = (text: string) =>
  text
    .replace(/[+‹›“”"]/g, ' ')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}…]/u.test(word));

const sentences = (text: string) =>
  text
    .split(/(?<=[.?!])\s+(?=[A-Z“‘{0-9$])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => words(sentence).length > 0);

/** What's wrong with one piece of text, by the guide. */
export function problems(copy: Copy): string[] {
  const found: string[] = [];
  const { text } = copy;
  for (const [pattern, fix] of RETIRED) if (pattern.test(text)) found.push(`retired word: ${fix}`);
  for (const pattern of FILLER) {
    if (pattern.test(text)) found.push(`filler: drop “${String(pattern.exec(text)?.[0])}”`);
  }
  for (const pattern of JARGON) {
    if (pattern.test(text)) found.push(`jargon: “${String(pattern.exec(text)?.[0])}”`);
  }
  if (/\b(?:e\.g|i\.e|etc)\b\.?/i.test(text))
    found.push('abbreviation: write “like” or “for example”');
  if (text.includes('!')) found.push('no exclamation marks');
  if (text.includes('...')) found.push('use … not ...');
  if (/[\p{L}]'[\p{L}]/u.test(text)) found.push('use ’ in contractions');
  if (text.includes('"')) found.push('use “ ” for quotes');
  if (NUMBER_WORDS.test(text)) found.push('use numerals');
  if (copy.helper && !HELPER_TEXT.has(text)) {
    found.push('helper text: only for errors, empty states, privacy, how-to steps and results');
  }

  const all = sentences(text);
  if (all.length > MAX_SENTENCES) found.push(`${String(all.length)} sentences: say less`);
  for (const sentence of all) {
    if (words(sentence).length > MAX_SENTENCE_WORDS) {
      found.push(`sentence over ${String(MAX_SENTENCE_WORDS)} words`);
    }
  }

  if (copy.kind === 'button' || copy.kind === 'heading') {
    const label = words(text);
    const max = copy.kind === 'button' ? MAX_BUTTON_WORDS : MAX_HEADING_WORDS;
    if (label.length > max) found.push(`${copy.kind} over ${String(max)} words`);
    if (/[.:;]$/.test(text)) found.push(`no end punctuation on a ${copy.kind}`);
    const capitalized = label
      .slice(1)
      .filter((word) => /^\p{Lu}/u.test(word) && !PROPER_NOUNS.has(word.replace(/\W+$/u, '')));
    if (capitalized.length > 0) found.push(`sentence case: “${capitalized.join(' ')}”`);
    if (copy.kind === 'button' && GENERIC_BUTTONS.has(text.toLowerCase())) {
      found.push('button says what it does, not yes or no');
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------------
// Finding the text

/** Source files whose text is never on screen: tables for import and for AI. */
const NOT_SHOWN = [
  'src/domain/bankCategories.ts',
  'src/domain/subcategoryDefinitions.ts',
  'src/domain/relatedWords.ts',
  'src/import/brands.ts',
  'src/app/bankLogos.ts',
];

const LABEL_ATTRIBUTES = new Set(['aria-label', 'placeholder', 'title', 'alt', 'label', 'message']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'legend', 'summary']);
const DEVELOPER_ERRORS = new Set(['Error', 'TypeError', 'RangeError']);

/** Static text in a node: literals and JSX text, with `{…}` for anything worked out at run time. */
function staticText(node: ts.Node): string {
  if (ts.isJsxText(node)) return node.text;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => `{…}${span.literal.text}`).join('');
  }
  if (ts.isJsxExpression(node)) return node.expression ? staticText(node.expression) : '';
  if (ts.isJsxElement(node)) return node.children.map(staticText).join('');
  if (ts.isParenthesizedExpression(node)) return staticText(node.expression);
  return '{…}';
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Text that reads as words to a person rather than code: a key, a class name, a CSS value. */
function looksLikeProse(text: string): boolean {
  const bare = text.replace(/\{…\}/g, '').trim();
  if (!/\p{Ll}{2,}/u.test(bare)) return false;
  if (!/\s/.test(bare) && !/^\p{Lu}\p{Ll}+$/u.test(bare)) return false;
  return (
    /^[\p{Lu}\p{N}‹“"‘'$({]/u.test(text) && !/[<>=;]|:\/\/|\.(?:tsx?|css|csv|json)\b/.test(bare)
  );
}

/** Leading comments on the node or the statement or property it sits in. */
function markedNotShown(node: ts.Node, source: string): boolean {
  let at = node;
  for (let depth = 0; depth < 6 && !ts.isSourceFile(at); depth++) {
    const ranges = ts.getLeadingCommentRanges(source, at.getFullStart()) ?? [];
    if (ranges.some((range) => /not on screen/i.test(source.slice(range.pos, range.end)))) {
      return true;
    }
    at = at.parent;
  }
  return false;
}

/** Strings code compares or throws at developers, not text for people. */
function isCodeString(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isBinaryExpression(parent)) {
    const op = parent.operatorToken.kind;
    if (
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken
    ) {
      return true;
    }
  }
  if (ts.isCaseClause(parent)) return true;
  if (ts.isNewExpression(parent) && DEVELOPER_ERRORS.has(parent.expression.getText())) return true;
  return false;
}

function hasTappable(node: ts.Node): boolean {
  return node
    .getChildren()
    .some(
      (child) =>
        (ts.isJsxElement(child) &&
          /^(?:button|a|input|select)$/.test(child.openingElement.tagName.getText())) ||
        hasTappable(child),
    );
}

/** A muted element holding a sentence, and nothing tappable: helper text. */
function isHelper(node: ts.JsxElement): boolean {
  const className = node.openingElement.attributes.properties.find(
    (p) => ts.isJsxAttribute(p) && p.name.getText() === 'className',
  );
  if (!className || !ts.isJsxAttribute(className) || !className.initializer) return false;
  if (!classTokens(className.initializer).includes('muted')) return false;
  return !hasTappable(node) && /[.?]$/.test(squash(staticText(node)));
}

export function extractCopy(source: string, file: string): Copy[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: Copy[] = [];
  const add = (text: string, kind: Copy['kind'], node: ts.Node, helper = false) => {
    const clean = squash(text);
    if (!/\p{L}{2,}/u.test(clean.replace(/\{…\}/g, ''))) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
    found.push({ text: clean, kind, file, line: line + 1, ...(helper && { helper }) });
  };
  const taken = new Set<ts.Node>();
  const take = (node: ts.Node) => {
    node.forEachChild(function mark(child) {
      taken.add(child);
      child.forEachChild(mark);
    });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (markedNotShown(node, source)) return;
    if (ts.isJsxElement(node) && isHelper(node)) {
      add(staticText(node), 'text', node, true);
      take(node);
      return;
    }
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText();
      if (tag === 'button' || tag === 'a' || HEADINGS.has(tag)) {
        // A link is labelled like a button: it's tapped to do one thing.
        add(staticText(node), HEADINGS.has(tag) ? 'heading' : 'button', node);
        take(node);
      }
    }
    if (ts.isJsxAttribute(node)) {
      if (LABEL_ATTRIBUTES.has(node.name.getText())) {
        if (node.initializer) add(staticText(node.initializer), 'label', node);
        return;
      }
      // className, key, type and the like are code. A prop can still hold JSX with text.
      const value = node.initializer;
      if (value && ts.isJsxExpression(value) && value.expression) {
        const inner = value.expression;
        if (
          ts.isJsxElement(inner) ||
          ts.isJsxFragment(inner) ||
          ts.isJsxSelfClosingElement(inner)
        ) {
          visit(inner);
        }
      }
      return;
    }
    if (ts.isJsxText(node)) {
      if (!taken.has(node)) add(node.text, 'text', node);
      return;
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      if (taken.has(node) || isCodeString(node)) return;
      const text = squash(staticText(node));
      if (looksLikeProse(text)) add(text, 'text', node);
      return;
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'test' || entry.name === 'fixtures' ? [] : sourceFiles(path);
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Every piece of text the app can show. */
export function appCopy(root: string): Copy[] {
  return sourceFiles(join(root, 'src'))
    .map((path) => relative(root, path))
    .filter((file) => !NOT_SHOWN.includes(file))
    .flatMap((file) => extractCopy(readFileSync(join(root, file), 'utf8'), file));
}
