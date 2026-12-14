import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

/**
 * The design check: every style class the app uses, and every one styles.css defines, is a part
 * listed in docs/design-guide.md. A new look means a new part in the guide, on purpose.
 */

/** A class name, or a family like `flow-*` built at run time from a template. */
const TOKEN = /^[a-z][a-z0-9-]*(?:\*)?$/;

/** Whether every string a `${…}` can give is empty or starts with a space. */
function addsWholeClasses(expression: ts.Node): boolean {
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return expression.text === '' || /^\s/.test(expression.text);
  }
  if (ts.isParenthesizedExpression(expression)) return addsWholeClasses(expression.expression);
  if (ts.isConditionalExpression(expression)) {
    return addsWholeClasses(expression.whenTrue) && addsWholeClasses(expression.whenFalse);
  }
  return false;
}

/** The class names in a `className` value. A template's `flow-${kind}` gives `flow-*`. */
export function classTokens(value: ts.Node): string[] {
  const found: string[] = [];
  const split = (text: string, before: boolean, after: boolean) => {
    const parts = text.split(/\s+/);
    parts.forEach((part, i) => {
      if (part === '') return;
      // A part touching a `${…}` on its right is the start of a family.
      if (after && i === parts.length - 1) found.push(`${part}*`);
      else if (before && i === 0) return;
      else found.push(part);
    });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent;
      // `x === 'a' ? …`: 'a' is a value being compared, not a class.
      if (
        ts.isBinaryExpression(parent) &&
        [
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ].includes(parent.operatorToken.kind)
      ) {
        return;
      }
      split(node.text, false, false);
      return;
    }
    if (ts.isTemplateExpression(node)) {
      // `trend-axis${on ? ' ahead' : ''}` adds whole classes; `flow-${kind}` builds one.
      const builds = node.templateSpans.map((span) => !addsWholeClasses(span.expression));
      split(node.head.text, false, builds[0] ?? false);
      node.templateSpans.forEach((span, i) => {
        visit(span.expression);
        split(span.literal.text, builds[i] ?? false, builds[i + 1] ?? false);
      });
      return;
    }
    node.forEachChild(visit);
  };
  visit(value);
  return found.filter((token) => TOKEN.test(token));
}

export interface ClassUse {
  name: string;
  file: string;
  line: number;
}

/** Every class a .tsx file puts in a `className`. */
export function extractClasses(source: string, file: string): ClassUse[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: ClassUse[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && node.name.getText() === 'className' && node.initializer) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
      for (const name of classTokens(node.initializer)) found.push({ name, file, line: line + 1 });
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return found;
}

/** Every class a stylesheet's selectors name. */
export function cssClasses(css: string): string[] {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, '{}');
  return [...new Set([...bare.matchAll(/\.([a-z][a-z0-9-]*)/g)].map((m) => m[1] ?? ''))];
}

/** The parts the guide allows: backticked `.names` in its "Parts" section. */
export function guideClasses(guide: string): Set<string> {
  const parts = guide.split(/^## /m).find((section) => section.startsWith('Parts')) ?? '';
  return new Set([...parts.matchAll(/`\.([a-z][a-z0-9-]*\*?)`/g)].map((m) => m[1] ?? ''));
}

/** Whether a class is a listed part, or in a listed family like `flow-*`. */
export function allowed(name: string, parts: Set<string>): boolean {
  if (parts.has(name)) return true;
  const stem = name.endsWith('*') ? name.slice(0, -1) : name;
  return [...parts].some((part) => part.endsWith('*') && stem.startsWith(part.slice(0, -1)));
}

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx') ? [path] : [];
  });
}

/** What breaks the guide: classes used or styled that it doesn't list. */
export function designProblems(root: string): string[] {
  const parts = guideClasses(readFileSync(join(root, 'docs/design-guide.md'), 'utf8'));
  const used = tsxFiles(join(root, 'src')).flatMap((path) =>
    extractClasses(readFileSync(path, 'utf8'), relative(root, path)),
  );
  const styled = cssClasses(readFileSync(join(root, 'src/app/styles.css'), 'utf8'));
  return [
    ...used
      .filter((use) => !allowed(use.name, parts))
      .map((use) => `${use.file}:${String(use.line)} .${use.name}: not a part in the guide`),
    ...styled
      .filter((name) => !allowed(name, parts))
      .map((name) => `src/app/styles.css .${name}: not a part in the guide`),
  ];
}
