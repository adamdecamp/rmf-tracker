// Type-aware checks for mistakes the compiler accepts. The project has no linter (CONTRIBUTING: no new dependencies
// without discussion), so these stand in for the typescript-eslint rules that catch real defects:
//   floating-promise   a promise that is neither awaited, returned, voided nor given a .catch (no-floating-promises)
//   misused-promise    an async function passed where a void callback is expected, such as onClick or forEach, so a
//                      rejection goes nowhere (no-misused-promises, checksVoidReturn)
//   non-exhaustive     a switch over a union of literals that misses a member and has no default
//                      (switch-exhaustiveness-check)
// Each check builds the whole program, which takes about as long as `pnpm typecheck`, so it runs as its own command
// (`pnpm check:type-rules`) and CI step rather than inside `pnpm test`.
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.join(import.meta.dirname, "..");

type Finding = { file: string; line: number; rule: string; text: string };

// Findings already reported as bugs and awaiting their own fix, by file, rule and the start of the flagged text. Fix the
// code and remove the entry; don't add entries to get a new finding through.
const KNOWN: { file: string; rule: string; text: string; why: string }[] = [
  { file: "src/lib/integ-connectors.ts", rule: "misused-promise", text: "async () => { if (g.__rmfIntegBusy) return;", why: "the connector timer's TAXII import and dueConnectors() can reject with no handler" },
];
// The rules' own test fixture holds the mistakes on purpose.
const FIXTURES = path.join("tests", "fixtures", "type-rules");

/** Runs every check on the program described by tsconfig.json and returns what it finds, in file order. */
export function checkTypeRules(root = ROOT): Finding[] {
  const parsed = ts.getParsedCommandLineOfConfigFile(path.join(root, "tsconfig.json"), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n")); },
  });
  if (!parsed) throw new Error("tsconfig.json could not be read.");
  const program = ts.createProgram(parsed.fileNames, { ...parsed.options, incremental: false });
  const checker = program.getTypeChecker();
  const out: Finding[] = [];

  const isPromiseLike = (t: ts.Type): boolean => {
    if (t.isUnion()) return t.types.some(isPromiseLike);
    const name = t.getSymbol()?.getName();
    return name === "Promise" || name === "PromiseLike";
  };
  const returnsPromise = (t: ts.Type) => t.getCallSignatures().some((s) => isPromiseLike(s.getReturnType()));
  const returnsVoidOnly = (t: ts.Type) => {
    const sigs = t.getNonNullableType().getCallSignatures();
    return sigs.length > 0 && sigs.every((s) => (s.getReturnType().flags & ts.TypeFlags.Void) !== 0);
  };
  // node:test's test() and describe() return promises that the runner tracks itself.
  const fromNodeTest = (call: ts.CallExpression) => {
    const sym = checker.getSymbolAtLocation(call.expression);
    const target = sym && sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
    return target?.declarations?.some((d) => /[\\/]@types[\\/]node[\\/]test\.d\.ts$/.test(d.getSourceFile().fileName)) ?? false;
  };
  // A .catch(), or a .then() with a rejection handler, settles the chain.
  const handled = (e: ts.Expression) =>
    ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)
    && (e.expression.name.text === "catch" || (e.expression.name.text === "then" && e.arguments.length >= 2));

  for (const sf of program.getSourceFiles()) {
    const rel = path.relative(root, sf.fileName);
    if (sf.isDeclarationFile || rel.startsWith("..") || rel.split(path.sep).includes("node_modules") || rel.startsWith(FIXTURES)) continue;
    const report = (n: ts.Node, rule: string) => {
      const text = n.getText(sf).replace(/\s+/g, " ").slice(0, 100), file = rel.split(path.sep).join("/");
      if (!KNOWN.some((k) => k.file === file && k.rule === rule && text.startsWith(k.text))) out.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, rule, text });
    };

    const visit = (n: ts.Node): void => {
      if (ts.isExpressionStatement(n)) {
        const e = n.expression;
        const assignment = ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.EqualsToken;
        if (!ts.isVoidExpression(e) && !assignment && !handled(e) && !(ts.isCallExpression(e) && fromNodeTest(e)) && isPromiseLike(checker.getTypeAtLocation(e))) report(n, "floating-promise");
      }
      // An argument or JSX attribute whose function returns a promise where the expected function returns void.
      const misused = (arg: ts.Expression) => {
        const expected = checker.getContextualType(arg);
        if (expected && returnsVoidOnly(expected) && returnsPromise(checker.getTypeAtLocation(arg))) report(arg, "misused-promise");
      };
      if (ts.isCallExpression(n) || ts.isNewExpression(n)) for (const a of n.arguments ?? []) misused(a);
      if (ts.isJsxAttribute(n) && n.initializer && ts.isJsxExpression(n.initializer) && n.initializer.expression) misused(n.initializer.expression);
      if (ts.isSwitchStatement(n) && !n.caseBlock.clauses.some(ts.isDefaultClause)) {
        const t = checker.getTypeAtLocation(n.expression);
        const members = t.isUnion() ? t.types : [t];
        if (members.every((m) => m.isLiteral() || (m.flags & (ts.TypeFlags.BooleanLiteral | ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0)) {
          const covered = new Set(n.caseBlock.clauses.flatMap((c) => (ts.isCaseClause(c) ? [checker.getTypeAtLocation(c.expression)] : [])));
          if (members.some((m) => !covered.has(m))) report(n.expression, "non-exhaustive");
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = checkTypeRules();
  for (const f of found) console.log(`${f.file}:${f.line}  ${f.rule}  ${f.text}`);
  console.log(found.length ? `\n${found.length} finding${found.length === 1 ? "" : "s"}.` : "No findings.");
  process.exitCode = found.length ? 1 : 0;
}
