import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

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
  'Claude',
  'Console',
  'Haiku',
  'Monarchy',
  'Safari',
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

export function extractCopy(source: string, file: string): Copy[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: Copy[] = [];
  const add = (text: string, kind: Copy['kind'], node: ts.Node) => {
    const clean = squash(text);
    if (!/\p{L}{2,}/u.test(clean.replace(/\{…\}/g, ''))) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
    found.push({ text: clean, kind, file, line: line + 1 });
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
