// Math Expression Parser - Tokenizer and AST generation

export type TokenType =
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

export interface Token {
  type: TokenType;
  value?: string;
  num?: number;
}

export type AstNode =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "identifier"; name: string }
  | { type: "binary"; op: string; left: AstNode; right: AstNode }
  | { type: "unary"; op: string; expr: AstNode }
  | { type: "call"; name: string; args: AstNode[] }
  | { type: "array"; elements: AstNode[] }
  | { type: "object"; properties: { key: string; value: AstNode }[] }
  | { type: "pipe"; left: AstNode; right: AstNode }
  | { type: "member"; object: AstNode; property: string }
  | { type: "index"; object: AstNode; index: AstNode }
  | { type: "invocation"; callee: AstNode; args: AstNode[] };

/**
 * Tokenizes a math expression string into a stream of tokens
 */
export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Skip whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Range operator
    if (input.substr(i, 2) === "..") {
      tokens.push({ type: "operator", value: ".." });
      i += 2;
      continue;
    }

    // Logical operators
    if (input.substr(i, 2) === "&&") {
      tokens.push({ type: "operator", value: "&&" });
      i += 2;
      continue;
    }
    if (input.substr(i, 2) === "||") {
      tokens.push({ type: "operator", value: "||" });
      i += 2;
      continue;
    }
    if (input.substr(i, 3) === "xor") {
      tokens.push({ type: "operator", value: "xor" });
      i += 3;
      continue;
    }

    // Dot operator
    if (ch === ".") {
      tokens.push({ type: "dot", value: "." });
      i++;
      continue;
    }

    // Punctuation
    if ("(),[]{}|:,$€£!".includes(ch)) {
      let t: TokenType = "comma";
      if (ch === "|") t = "pipe";
      else if (ch === ":") t = "colon";
      else if (ch === "(") t = "lparen";
      else if (ch === ")") t = "rparen";
      else if (ch === "[") t = "lbracket";
      else if (ch === "]") t = "rbracket";
      else if (ch === "{") t = "lbrace";
      else if (ch === "}") t = "rbrace";
      else if ("$€£".includes(ch)) t = "identifier";
      else if (ch === "!") t = "operator";
      tokens.push({ type: t, value: ch });
      i++;
      continue;
    }

    // Multi-character operators
    if (["==", "!=", ">=", "<=", "=>"].includes(input.substr(i, 2))) {
      tokens.push({ type: "operator", value: input.substr(i, 2) });
      i += 2;
      continue;
    }

    // Single-character operators
    if ("+-*/^%><=·×≥≤".includes(ch)) {
      tokens.push({ type: "operator", value: ch });
      i++;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'") {
      let v = "";
      i++;
      while (i < input.length && input[i] !== ch) v += input[i++];
      i++;
      tokens.push({ type: "string", value: v });
      continue;
    }

    // Numbers
    if (/[0-9.]/.test(ch)) {
      let v = "";
      while (i < input.length && /[0-9._]/.test(input[i])) {
        if (input[i] !== "_") v += input[i];
        i++;
      }
      tokens.push({ type: "number", num: parseFloat(v) });
      // Implicit multiplication: 5x, 5(x), 5sin
      if (
        i < input.length &&
        (/[a-zA-Z_π∞∑√$€£]/.test(input[i]) || input[i] === "(")
      ) {
        tokens.push({ type: "operator", value: "*" });
      }
      continue;
    }

    // Identifiers and special symbols
    if (/[a-zA-Z_π∞∑√]/.test(ch)) {
      let v = "";
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++];
      if (v === "" && "π∞∑√".includes(ch)) {
        v = ch;
        i++;
      }
      const lv = v.toLowerCase();
      if (lv === "and") tokens.push({ type: "operator", value: "&&" });
      else if (lv === "or") tokens.push({ type: "operator", value: "||" });
      else if (lv === "xor") tokens.push({ type: "operator", value: "xor" });
      else if (lv === "not") tokens.push({ type: "operator", value: "!" });
      else tokens.push({ type: "identifier", value: v });
      continue;
    }

    // Skip unknown characters
    i++;
  }

  tokens.push({ type: "eof" });
  return tokens;
}

/**
 * Parses a token stream into an Abstract Syntax Tree
 */
export function parseTokens(tokens: Token[]): AstNode {
  let idx = 0;

  const curr = () => tokens[idx] || { type: "eof" };
  const next = () => tokens[idx++];
  const match = (t: string) => curr().type === t || curr().value === t;
  const consume = (t: string) => (match(t) ? next() : null);

  // Primary expressions
  const prim = (): AstNode => {
    const t = curr();
    let node: AstNode;

    if (t.type === "number") {
      next();
      node = { type: "number", value: t.num! };
    } else if (t.type === "string") {
      next();
      node = { type: "string", value: t.value! };
    } else if (t.type === "identifier") {
      const name = next().value!;
      if (consume("lparen")) {
        const args: AstNode[] = [];
        if (!match("rparen")) {
          do args.push(pipe());
          while (consume("comma"));
        }
        consume("rparen");
        node = { type: "call", name, args };
      } else {
        node = { type: "identifier", name };
      }
    } else if (consume("lparen")) {
      node = pipe();
      consume("rparen");
    } else if (consume("lbracket")) {
      const elements: AstNode[] = [];
      if (!match("rbracket")) {
        do elements.push(pipe());
        while (consume("comma"));
      }
      consume("rbracket");
      node = { type: "array", elements };
    } else if (consume("lbrace")) {
      const props: { key: string; value: AstNode }[] = [];
      if (!match("rbrace")) {
        do {
          const k = next().value!;
          consume("colon");
          props.push({ key: k, value: pipe() });
        } while (consume("comma"));
      }
      consume("rbrace");
      node = { type: "object", properties: props };
    } else {
      throw new Error(`Unexpected token: ${curr().value} at ${curr().type}`);
    }

    // Postfix operations: member access, indexing, invocation
    while (true) {
      if (match("dot")) {
        consume("dot");
        const m = next().value!;
        node = { type: "member", object: node, property: m };
      } else if (consume("lbracket")) {
        const index = pipe();
        consume("rbracket");
        node = { type: "index", object: node, index };
      } else if (consume("lparen")) {
        const args: AstNode[] = [];
        if (!match("rparen")) {
          do args.push(pipe());
          while (consume("comma"));
        }
        consume("rparen");
        node = { type: "invocation", callee: node, args } as AstNode;
      } else {
        break;
      }
    }

    return node;
  };

  // Unary expressions
  const unary = (): AstNode =>
    match("operator") && "+-!".includes(curr().value!)
      ? { type: "unary", op: next().value!, expr: unary() }
      : prim();

  // Operator precedence
  const prec = (op: string): number => {
    if (op === "||") return 0.1;
    if (op === "&&") return 0.2;
    if (op === "xor") return 0.15;
    if (["==", "!=", ">", "<", ">=", "<="].includes(op)) return 0.5;
    if (op === "..") return 0.6;
    if (op === "^") return 4;
    if ("*/%·×".includes(op)) return 3;
    if ("+-".includes(op)) return 2;
    return 1;
  };

  // Binary expressions with precedence climbing
  const binary = (lev: number, left: AstNode): AstNode => {
    while (match("operator")) {
      const op = curr().value!;
      const p = prec(op);
      if (p < lev) break;
      next();
      let right = unary();
      while (match("operator") && prec(curr().value!) > p) {
        right = binary(p + 1, right);
      }
      left = { type: "binary", op, left, right };
    }
    return left;
  };

  // Pipe expressions
  const pipe = (): AstNode => {
    let left = binary(0, unary());
    while (match("pipe")) {
      next();
      const right = binary(0, unary());
      left = { type: "pipe", left, right };
    }
    return left;
  };

  return pipe();
}

/**
 * Convenience function: tokenize and parse in one step
 */
export function parseExpression(input: string): AstNode {
  const tokens = tokenize(input);
  return parseTokens(tokens);
}

/**
 * Extract all variable names from an AST
 */
export function extractVariables(node: AstNode): Set<string> {
  const vars = new Set<string>();

  const walk = (n: AstNode) => {
    switch (n.type) {
      case "identifier":
        vars.add(n.name);
        break;
      case "binary":
        walk(n.left);
        walk(n.right);
        break;
      case "unary":
        walk(n.expr);
        break;
      case "call":
        n.args.forEach(walk);
        break;
      case "array":
        n.elements.forEach(walk);
        break;
      case "object":
        n.properties.forEach((p) => walk(p.value));
        break;
      case "pipe":
        walk(n.left);
        walk(n.right);
        break;
      case "member":
        walk(n.object);
        break;
      case "index":
        walk(n.object);
        walk(n.index);
        break;
      case "invocation":
        walk(n.callee);
        n.args.forEach(walk);
        break;
    }
  };

  walk(node);
  return vars;
}
