import { ExecutionLimitError } from "./limits";

/** Pure syntax parsing. Unit lookup is supplied by the evaluator. */
// Parser
type TokenType =
  | "number"
  | "string"
  | "identifier"
  | "operator"
  | "lparen"
  | "rparen"
  | "lbracket"
  | "rbracket"
  | "lbrace"
  | "rbrace"
  | "comma"
  | "colon"
  | "pipe"
  | "dot"
  | "eof";
interface Token {
  start: number;
  type: TokenType;
  value?: string;
  num?: number;
  /** A line break before the token cannot imply multiplication. */
  newline?: boolean;
  /** whitespace immediately before this token */
  spaced?: boolean;
}
export type AstNode =
  | { type: "number"; value: number; literal?: string }
  | { type: "string"; value: string }
  | { type: "identifier"; name: string; /** written right after a value: prefer unit meaning */ unit?: boolean }
  | { type: "binary"; op: string; left: AstNode; right: AstNode }
  | { type: "comparison"; operands: AstNode[]; operators: string[] }
  | { type: "unary"; op: string; expr: AstNode }
  | { type: "postfix"; op: "!" | "%"; expr: AstNode }
  | { type: "convert"; expr: AstNode; unit: string; keyword: string }
  | { type: "call"; name: string; args: AstNode[] }
  | { type: "array"; elements: AstNode[] }
  | { type: "object"; properties: { key: string; value: AstNode }[] }
  | { type: "pipe"; left: AstNode; right: AstNode }
  | { type: "member"; object: AstNode; property: string }
  | { type: "index"; object: AstNode; index: AstNode }
  | { type: "invocation"; callee: AstNode; args: AstNode[] };

function isPercentExpression(node: AstNode): boolean {
  return (node.type === "postfix" && node.op === "%") ||
    (node.type === "binary" && (node.op === "+" || node.op === "-") &&
      isPercentExpression(node.left) && isPercentExpression(node.right));
}

/** In `150 + 10%` the right operand is relative to 150. A sum of percentages stays a sum. */
export function relativePercentOperand(node: Extract<AstNode, { type: "binary" }>): AstNode | undefined {
  if ((node.op === "+" || node.op === "-") && node.right.type === "postfix" &&
      node.right.op === "%" && !isPercentExpression(node.left))
    return node.right.expr;
}

const PAPER_FUNCTIONS = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "ln", "log", "sqrt", "cbrt", "exp", "abs"]);

const OPERATOR_ALIASES: Record<string, string> = {
  "·": "*",
  "×": "*",
  "÷": "/",
  "−": "-",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
};

export function tokenize(input: string): Token[] {
  if (input.length > 100_000) throw new ExecutionLimitError("Expression is too long (max 100,000 characters)");
  const tokens: Token[] = [];
  let i = 0;
  const last = () => tokens[tokens.length - 1];
  let pendingSpace = false;
  let nesting = 0;
  let pendingNewline = false;
  let tokenStart = 0;
  const push = (token: Omit<Token, "start">) => {
    const t: Token = {...token, start: tokenStart};
    if (tokens.length >= 10_000) throw new ExecutionLimitError("Expression has too many tokens (max 10,000)");
    if (["lparen", "lbracket", "lbrace"].includes(t.type)) nesting++;
    else if (["rparen", "rbracket", "rbrace"].includes(t.type)) nesting--;
    if (nesting > 128) throw new ExecutionLimitError("Expression is too deeply nested (max 128)");
    if (pendingSpace) t.spaced = true;
    if (pendingNewline) t.newline = true;
    pendingNewline = false;
    pendingSpace = false;
    tokens.push(t);
  };
  while (i < input.length) {
    tokenStart = i;
    const ch = input[i];
    if (/\s/.test(ch)) {
      pendingSpace = true;
      if (ch === "\n") pendingNewline = true;
      i++;
      continue;
    }
    const two = input.substr(i, 2);
    // Trailing comments
    if (two === "//" || ch === "#") {
      while (i < input.length && input[i] !== "\n") i++;
      continue;
    }
    if (two === "..") {
      push({ type: "operator", value: ".." });
      i += 2;
      continue;
    }
    if (two === "**") {
      push({ type: "operator", value: "^" });
      i += 2;
      continue;
    }
    if (["==", "!=", ">=", "<=", "=>", "&&", "||"].includes(two)) {
      push({ type: "operator", value: two });
      i += 2;
      continue;
    }
    const startsNumber =
      /[0-9]/.test(ch) ||
      (ch === "." &&
        /[0-9]/.test(input[i + 1] ?? "") &&
        !(last() && ["identifier", "rparen", "rbracket"].includes(last().type)));
    if (startsNumber) {
      let v = "";
      let dots = 0;
      while (i < input.length && /[0-9._]/.test(input[i])) {
        if (input[i] === ".") {
          if (input[i + 1] === ".") break; // range operator
          dots++;
        }
        if (input[i] !== "_") v += input[i];
        i++;
      }
      if (dots > 1) throw new Error(`Invalid number "${v}"`);
      // Scientific notation: 1e3, 2.5e-3, 1E+5
      const exp = input.slice(i).match(/^[eE][+-]?[0-9]+/);
      if (exp) {
        v += exp[0];
        i += exp[0].length;
      }
      const num = parseFloat(v);
      if (!Number.isFinite(num)) throw new Error(`The number ${v} is too large (overflow)`);
      push({ type: "number", num, value: v });
      continue;
    }
    if (ch === ".") {
      push({ type: "dot", value: "." });
      i++;
      continue;
    }
    if ("()[]{}|:,".includes(ch)) {
      const types: Record<string, TokenType> = {
        "(": "lparen", ")": "rparen", "[": "lbracket", "]": "rbracket",
        "{": "lbrace", "}": "rbrace", "|": "pipe", ":": "colon", ",": "comma",
      };
      push({ type: types[ch], value: ch });
      i++;
      continue;
    }
    if ("$€£".includes(ch)) {
      push({ type: "identifier", value: ch });
      i++;
      continue;
    }
    if (ch === "°") {
      // °C / °F / °K, or a bare degree sign (angle)
      const m = input.slice(i + 1).match(/^([CFK])(?![A-Za-z0-9_])/);
      if (m) {
        push({ type: "identifier", value: m[1] });
        i += 2;
      } else {
        push({ type: "identifier", value: "deg" });
        i++;
      }
      continue;
    }
    if (ch === "√") {
      push({ type: "operator", value: "√" });
      i++;
      continue;
    }
    if (OPERATOR_ALIASES[ch]) {
      push({ type: "operator", value: OPERATOR_ALIASES[ch] });
      i++;
      continue;
    }
    if ("+-*/^%><=!".includes(ch)) {
      push({ type: "operator", value: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let v = "";
      i++;
      while (i < input.length && input[i] !== ch) {
        if (input[i] === "\\" && i + 1 < input.length) {
          const escaped = input[i + 1];
          const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", "\\": "\\", '"': '"', "'": "'" };
          // Preserve unknown escapes, e.g. LaTeX commands and file paths.
          v += Object.hasOwn(escapes, escaped) ? escapes[escaped] : "\\" + escaped;
          i += 2;
        } else v += input[i++];
      }
      if (i >= input.length) throw new Error("Missing closing quote");
      i++;
      push({ type: "string", value: v });
      continue;
    }
    if (ch === "π" || ch === "∞") {
      push({ type: "identifier", value: ch });
      i++;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let v = "";
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++];
      const lv = v.toLowerCase();
      if (lv === "and") push({ type: "operator", value: "&&" });
      else if (lv === "or") push({ type: "operator", value: "||" });
      else if (lv === "xor") push({ type: "operator", value: "xor" });
      else if (lv === "not") push({ type: "operator", value: "not" });
      else if (lv === "mod") push({ type: "operator", value: "mod" });
      else push({ type: "identifier", value: v });
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }
  push({ type: "eof" });
  return tokens;
}

const CONVERSION_WORDS = new Set(["in", "to", "as"]);
const TERMINATORS = new Set<TokenType>(["eof", "rparen", "rbracket", "rbrace", "comma", "pipe"]);

function precedence(op: string): number | null {
  switch (op) {
    case "=>": return 0.01;
    case "=": return 0.05;
    case "||": return 0.1;
    case "xor": return 0.15;
    case "&&": return 0.2;
    case "==": case "!=": case ">": case "<": case ">=": case "<=": return 0.5;
    case "..": return 0.6;
    case "+": case "-": return 2;
    case "*": case "/": case "%": case "mod": return 3;
    case "^": return 4;
  }
  return null;
}

function describeToken(t: Token): string {
  if (t.type === "eof") return "end of line";
  if (t.type === "number") return String(t.num);
  return `"${t.value}"`;
}

/** Length of a conversion suffix starting at the given token. */
export function conversionTokenCount(tokens: readonly Token[], index: number): number {
  const keyword = tokens[index], unit = tokens[index + 1], slash = tokens[index + 2];
  const endsExpression = (token: Token | undefined) => !token || TERMINATORS.has(token.type) ||
    token.type === "operator" && token.value === "=>";
  if (keyword?.type !== "identifier" || !CONVERSION_WORDS.has(keyword.value!.toLowerCase()) || unit?.type !== "identifier") return 0;
  if (endsExpression(slash)) return 2;
  return slash?.type === "operator" && slash.value === "/" && tokens[index + 3]?.type === "identifier" && endsExpression(tokens[index + 4]) ? 4 : 0;
}

export function parseExpression(input: string, expressionUnit: (name: string, afterNumber: boolean) => string | null): AstNode {
  const tokens = tokenize(input);
  let idx = 0;
  const curr = () => tokens[idx] || { type: "eof" as TokenType };
  const peek = (k: number) => tokens[idx + k] || { type: "eof" as TokenType };
  const next = () => tokens[idx++];
  const match = (t: string) => curr().type === t || curr().value === t;
  const consume = (t: string) => (match(t) ? next() : null);
  const expect = (t: TokenType, what: string) => {
    if (curr().type === t) return next();
    if (curr().type === "eof") throw new Error(`Missing ${what}`);
    throw new Error(`Expected ${what} but found ${describeToken(curr())}`);
  };
  const conversionLength = () => conversionTokenCount(tokens, idx);

  const parseArgs = (closer: TokenType, what: string): AstNode[] => {
    const args: AstNode[] = [];
    if (curr().type !== closer) {
      do args.push(pipe());
      while (consume("comma"));
    }
    expect(closer, what);
    return args;
  };

  /**
   * `%` attached to a value (`10%`) is a percent sign — unless an operand
   * directly follows (`10%3`). A spaced `%` (`7 % 3`, `7 % -3`) is modulo.
   * `of` always makes it a percent: `20 % of 150`.
   */
  const percentAhead = () => {
    if (!(curr().type === "operator" && curr().value === "%")) return false;
    const n = peek(1);
    if (n.type === "identifier" && (n.value!.toLowerCase() === "of" || tipAhead(1))) return true;
    if (curr().spaced) return false;
    if (n.type === "identifier") return CONVERSION_WORDS.has(n.value!.toLowerCase()) || !!expressionUnit(n.value!, true);
    return !["number", "lparen", "lbracket", "string"].includes(n.type);
  };

  const tipAhead = (offset = 0) => peek(offset).value?.toLowerCase() === "tip" && peek(offset + 1).value?.toLowerCase() === "on";

  const prim = (): AstNode => {
    const t = curr();
    let node: AstNode;
    if (t.type === "number") {
      next();
      node = { type: "number", value: t.num!, literal: t.value };
    } else if (t.type === "string") {
      next();
      node = { type: "string", value: t.value! };
    } else if (t.type === "identifier") {
      const name = next().value!;
      if ("$€£".includes(name) && curr().type === "number") {
        // $5 → 5 usd
        const amount = next().num!;
        node = {
          type: "binary",
          op: "*",
          left: { type: "number", value: amount },
          right: { type: "identifier", name, unit: true },
        };
      } else if (!curr().newline && consume("lparen")) {
        node = { type: "call", name, args: parseArgs("rparen", `closing parenthesis ) for ${name}(`) };
      } else if (PAPER_FUNCTIONS.has(name.toLowerCase()) && curr().spaced &&
                 ["number", "identifier"].includes(curr().type) && !curr().newline) {
        node = {type: "call", name, args: [binary(3, unary(), true)]};
      } else node = { type: "identifier", name };
    } else if (consume("lparen")) {
      node = pipe();
      expect("rparen", "closing parenthesis )");
      if (node.type === "comparison") node = {type: "unary", op: "+", expr: node};
    } else if (consume("lbracket")) {
      node = { type: "array", elements: parseArgs("rbracket", "closing bracket ]") };
    } else if (consume("lbrace")) {
      const props: { key: string; value: AstNode }[] = [];
      if (!match("rbrace"))
        do {
          const k = next();
          if (k.type !== "identifier" && k.type !== "string")
            throw new Error(`Expected a property name but found ${describeToken(k)}`);
          expect("colon", `":" after ${k.value}`);
          props.push({ key: k.value!, value: pipe() });
        } while (consume("comma"));
      expect("rbrace", "closing brace }");
      node = { type: "object", properties: props };
    } else if (t.type === "eof") {
      throw new Error("Incomplete expression — a value is missing at the end");
    } else if (t.type === "rparen") {
      throw new Error("Unexpected ) — there's no matching (");
    } else {
      throw new Error(`Unexpected ${describeToken(t)}`);
    }
    while (true) {
      if (match("dot")) {
        consume("dot");
        const m = next();
        if (!m || m.type !== "identifier") throw new Error("Expected a property name after \".\"");
        node = { type: "member", object: node, property: m.value! };
      } else if (curr().type === "lbracket") {
        next();
        const index = pipe();
        expect("rbracket", "closing bracket ]");
        node = { type: "index", object: node, index };
      } else if (
        curr().type === "lparen" &&
        (node.type === "member" || node.type === "call" || node.type === "invocation" || node.type === "index")
      ) {
        // (f)(x), obj.method(x) — but `2(3)` is implicit multiplication
        next();
        node = { type: "invocation", callee: node, args: parseArgs("rparen", "closing parenthesis )") };
      } else if (curr().type === "operator" && curr().value === "!") {
        next();
        node = { type: "postfix", op: "!", expr: node };
      } else if (percentAhead()) {
        next();
        node = { type: "postfix", op: "%", expr: node };
        if (tipAhead()) {
          next(); next();
          node = { type: "binary", op: "*", left: node, right: binary(3, unary(), true) };
        } else if (curr().type === "identifier" && curr().value!.toLowerCase() === "of") {
          next();
          // `20% of 150` — binds like multiplication
          const right = binary(precedence("^")!, unary());
          node = { type: "binary", op: "*", left: node, right };
        }
      } else break;
    }
    return node;
  };

  // Unary +/- bind looser than ^ so that -2^2 = -(2^2) = -4.
  const unary = (): AstNode => {
    if (curr().type === "operator" && ["+", "-", "!", "not", "√"].includes(curr().value!)) {
      const raw = next().value!;
      const op = raw === "not" ? "!" : raw;
      const operand = unary();
      if (op === "√") return { type: "call", name: "sqrt", args: [binary(precedence("^")!, operand)] };
      return {
        type: "unary",
        op,
        expr: op === "!" ? operand : binary(precedence("^")!, operand),
      };
    }
    return prim();
  };

  /** Operator at the current position (including implicit multiplication). */
  const peekOp = (): { op: string; prec: number; implicit: boolean } | null => {
    const t = curr();
    if (t.type === "operator") {
      const p = precedence(t.value!);
      return p === null ? null : { op: t.value!, prec: p, implicit: false };
    }
    if (t.newline) return null;
    // Implicit multiplication: 2x, 2 km, 2(3), (1+2)(3+4), pi rad
    const prev = tokens[idx - 1];
    if (!prev) return null;
    if (conversionLength()) return null;
    if (t.type === "identifier" && t.value!.toLowerCase() === "of") return null;
    const unitAfterNumber = t.type === "identifier" && (prev.type === "number" || prev.type === "operator" && (prev.value === "!" || prev.value === "%")) && expressionUnit(t.value!, true);
    if (unitAfterNumber) return { op: "*", prec: 3.5, implicit: true };
    const prevOk = prev.type === "number" || prev.type === "rparen" || prev.type === "identifier";
    if (!prevOk) return null;
    if (t.type === "identifier" || (t.type === "lparen" && prev.type !== "identifier"))
      return { op: "*", prec: 3, implicit: true };
    return null;
  };

  const endsWithUnit = (n: AstNode): boolean =>
    (n.type === "identifier" && !!n.unit) ||
    (n.type === "binary" && n.op === "*" && endsWithUnit(n.right));

  const binary = (lev: number, left: AstNode, implicitOnly = false): AstNode => {
    while (true) {
      const o = peekOp();
      if (!o || o.prec < lev || (implicitOnly && (!o.implicit && o.op !== "^" || o.implicit &&
          curr().type === "identifier" && PAPER_FUNCTIONS.has(curr().value!.toLowerCase())))) break;
      if (!o.implicit) next();
      let right = unary();
      if (right.type === "identifier" && ((o.implicit && (expressionUnit(right.name, true) || left.type === "number" || left.type === "identifier" || left.type === "call" || endsWithUnit(left))) || (o.op === "/" && endsWithUnit(left)))) {
        right = { ...right, unit: true };
        // A rate suffix belongs to the quantity even on the right of * or /.
        if (o.implicit && expressionUnit(right.name, true) && curr().value === "/" && peek(1).type === "identifier" &&
            expressionUnit(peek(1).value!, true) && !["lparen", "dot", "lbracket"].includes(peek(2).type) && peek(2).value !== "^") {
          next();
          right = {type: "binary", op: "/", left: right, right: {type: "identifier", name: next().value!, unit: true}};
        }
      }
      // ^ is right-associative: 2^3^2 = 2^(3^2)
      while (true) {
        const n = peekOp();
        if (!n) break;
        if (n.prec > o.prec) {
          const following = binary(n.prec, right, implicitOnly);
          if (following === right) break;
          right = following;
        }
        else if (n.op === "^" && o.op === "^" && !n.implicit) right = binary(n.prec, right, implicitOnly);
        else break;
      }
      if ([">", "<", ">=", "<=", "==", "!="].includes(o.op)) {
        if (left.type === "comparison") left = {type: "comparison", operands: [...left.operands, right], operators: [...left.operators, o.op]};
        else left = {type: "comparison", operands: [left, right], operators: [o.op]};
      } else left = { type: "binary", op: o.op, left, right };
    }
    return left;
  };

  const conversion = (): AstNode => {
    let node = binary(0, unary());
    let len: number;
    while ((len = conversionLength())) {
      const keyword = next().value!.toLowerCase();
      let unit = next().value!;
      if (len === 4) {
        next();
        unit += "/" + next().value!;
      }
      node = { type: "convert", expr: node, unit, keyword };
    }
    return node;
  };

  const pipe = (): AstNode => {
    let left = conversion();
    while (match("pipe")) {
      next();
      const right = conversion();
      left = { type: "pipe", left, right };
    }
    return left;
  };

  const ast = pipe();
  if (curr().type !== "eof") {
    const t = curr();
    if (t.type === "rparen") throw new Error("Unexpected ) — there's no matching (");
    throw new Error(`Unexpected ${describeToken(t)} — check for a missing operator`);
  }
  return ast;
}

