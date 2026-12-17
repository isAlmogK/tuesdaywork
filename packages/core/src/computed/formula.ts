// The formula language of formula columns: a tokenizer, a recursive-descent parser and an evaluator. No imports and no
// eval: the web app's Client Components run it through `@tuesday/core/computed`.
//
// Grammar, loosest first:  comparison := concat (("=" | "!=" | "<>" | "<" | ">" | "<=" | ">=") concat)?
//   concat := additive ("&" additive)*    additive := term (("+" | "-") term)*    term := unary (("*" | "/") unary)*
//   unary := "-" unary | primary          primary := number | string | TRUE | FALSE | {ref} | NAME "(" args ")" | "(" expr ")"

export interface FDate { date: string }
export type FValue = number | string | boolean | FDate | null;
export interface Ref { name: string; part: "start" | "end" | null }

type BinOp = "+" | "-" | "*" | "/" | "&" | "=" | "<>" | "<" | ">" | "<=" | ">=";
export type Node =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "ref"; ref: Ref }
  | { t: "neg"; e: Node }
  | { t: "bin"; op: BinOp; l: Node; r: Node }
  | { t: "call"; fn: string; args: Node[] };

export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormulaError";
  }
}

export const MAX_FORMULA_LENGTH = 2000;
const MAX_DEPTH = 50;

/** Each function's argument count: [min, max]. */
const FUNCTIONS: Record<string, [number, number]> = {
  IF: [2, 3], AND: [1, 50], OR: [1, 50], NOT: [1, 1], DAYS: [2, 2], TODAY: [0, 0],
  ROUND: [1, 2], ROUNDUP: [1, 2], ROUNDDOWN: [1, 2], ABS: [1, 1],
  MIN: [1, 50], MAX: [1, 50], SUM: [1, 50], AVERAGE: [1, 50], CONCATENATE: [1, 50],
};
export const FORMULA_FUNCTIONS = Object.keys(FUNCTIONS);

// ---- Tokens ----

type Token =
  | { k: "num"; v: number; at: number }
  | { k: "str"; v: string; at: number }
  | { k: "name"; v: string; at: number }
  | { k: "ref"; ref: Ref; at: number }
  | { k: "op"; v: string; at: number }
  | { k: "end"; at: number };

class ParseError extends Error {}

/** A reference's inside: "Timeline#End" → { name: "Timeline", part: "end" }. Any other # is part of the title. */
function splitRef(raw: string): Ref {
  const m = /^(.*)#(start|end)$/i.exec(raw);
  return m ? { name: m[1]!.trim(), part: m[2]!.toLowerCase() as "start" | "end" } : { name: raw.trim(), part: null };
}

/** Reads a quoted string starting at the quote; "" inside is one quote. Returns the text and the index after it. */
function readString(src: string, start: number): { v: string; next: number } {
  let v = "";
  let i = start + 1;
  for (;;) {
    if (i >= src.length) throw new ParseError("A text value is missing its closing quote");
    if (src[i] === '"') {
      if (src[i + 1] === '"') { v += '"'; i += 2; continue; }
      return { v, next: i + 1 };
    }
    v += src[i];
    i++;
  }
}

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+(\.\d*)?|\.\d+)/.exec(src.slice(i));
      if (!m) throw new ParseError(`Unexpected "${c}" at ${i + 1}`);
      out.push({ k: "num", v: Number(m[0]), at: i });
      i += m[0].length;
      continue;
    }
    if (c === '"') {
      const s = readString(src, i);
      out.push({ k: "str", v: s.v, at: i });
      i = s.next;
      continue;
    }
    if (c === "{") {
      const close = src.indexOf("}", i + 1);
      if (close < 0) throw new ParseError("A column reference is missing its closing }");
      const ref = splitRef(src.slice(i + 1, close));
      if (!ref.name) throw new ParseError(`An empty column reference at ${i + 1}`);
      out.push({ k: "ref", ref, at: i });
      i = close + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ k: "name", v: m[0], at: i });
      i += m[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>" || two === "!=") {
      out.push({ k: "op", v: two === "!=" ? "<>" : two, at: i });
      i += 2;
      continue;
    }
    if ("+-*/&=<>(),".includes(c)) {
      out.push({ k: "op", v: c, at: i });
      i++;
      continue;
    }
    throw new ParseError(`Unexpected "${c}" at ${i + 1}`);
  }
  out.push({ k: "end", at: src.length });
  return out;
}

// ---- Parser ----

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    const node = this.comparison();
    const t = this.peek();
    if (t.k !== "end") throw new ParseError(`Unexpected ${describe(t)} at ${t.at + 1}`);
    return node;
  }

  private peek(): Token { return this.tokens[this.i]!; }
  private next(): Token { return this.tokens[this.i++]!; }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t.k === "op" && t.v === v;
  }
  private expect(v: string): void {
    const t = this.next();
    if (t.k !== "op" || t.v !== v) throw new ParseError(t.k === "end" ? `Missing "${v}" at the end` : `Expected "${v}" at ${t.at + 1}`);
  }
  private nest<T>(f: () => T): T {
    if (++this.depth > MAX_DEPTH) throw new ParseError(`The formula is nested too deep (at most ${MAX_DEPTH} levels)`);
    try { return f(); } finally { this.depth--; }
  }

  private comparison(): Node {
    const l = this.concat();
    const t = this.peek();
    if (t.k === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(t.v)) {
      this.next();
      return { t: "bin", op: t.v as BinOp, l, r: this.concat() };
    }
    return l;
  }
  private concat(): Node {
    let l = this.additive();
    while (this.isOp("&")) { this.next(); l = { t: "bin", op: "&", l, r: this.additive() }; }
    return l;
  }
  private additive(): Node {
    let l = this.term();
    while (this.isOp("+") || this.isOp("-")) {
      const op = (this.next() as { v: string }).v as BinOp;
      l = { t: "bin", op, l, r: this.term() };
    }
    return l;
  }
  private term(): Node {
    let l = this.unary();
    while (this.isOp("*") || this.isOp("/")) {
      const op = (this.next() as { v: string }).v as BinOp;
      l = { t: "bin", op, l, r: this.unary() };
    }
    return l;
  }
  private unary(): Node {
    if (this.isOp("-")) { this.next(); return this.nest(() => ({ t: "neg", e: this.unary() })); }
    if (this.isOp("+")) { this.next(); return this.unary(); }
    return this.primary();
  }
  private primary(): Node {
    const t = this.next();
    switch (t.k) {
      case "num": return { t: "num", v: t.v };
      case "str": return { t: "str", v: t.v };
      case "ref": return { t: "ref", ref: t.ref };
      case "name": {
        const upper = t.v.toUpperCase();
        if (upper === "TRUE" || upper === "FALSE") return { t: "bool", v: upper === "TRUE" };
        const arity = FUNCTIONS[upper];
        if (!arity) throw new ParseError(`Unknown function ${t.v}. Functions: ${FORMULA_FUNCTIONS.join(", ")}`);
        this.expect("(");
        return this.nest(() => {
          const args: Node[] = [];
          if (!this.isOp(")")) {
            do { args.push(this.comparison()); } while (this.isOp(",") && this.next());
          }
          this.expect(")");
          if (args.length < arity[0] || args.length > arity[1]) {
            const want = arity[0] === arity[1] ? `${arity[0]}` : arity[1] >= 50 ? `at least ${arity[0]}` : `${arity[0]} or ${arity[1]}`;
            throw new ParseError(`${upper} takes ${want} argument${want === "1" ? "" : "s"}`);
          }
          return { t: "call", fn: upper, args };
        });
      }
      case "op":
        if (t.v === "(") {
          return this.nest(() => {
            const e = this.comparison();
            this.expect(")");
            return e;
          });
        }
        throw new ParseError(`Unexpected "${t.v}" at ${t.at + 1}`);
      case "end":
        throw new ParseError("The formula ends too early");
    }
  }
}

function describe(t: Token): string {
  switch (t.k) {
    case "num": return `number ${t.v}`;
    case "str": return "text";
    case "name": return `"${t.v}"`;
    case "ref": return `{${t.ref.name}}`;
    case "op": return `"${t.v}"`;
    case "end": return "end";
  }
}

export function parseFormula(expr: string): { ok: true; ast: Node } | { ok: false; error: string } {
  if (expr.length > MAX_FORMULA_LENGTH) return { ok: false, error: `A formula can be at most ${MAX_FORMULA_LENGTH.toLocaleString("en-US")} characters` };
  if (!expr.trim()) return { ok: false, error: "The formula is empty" };
  try {
    return { ok: true, ast: new Parser(tokenize(expr)).parse() };
  } catch (err) {
    if (err instanceof ParseError) return { ok: false, error: err.message };
    throw err;
  }
}

/** A small cache of parsed formulas: a board renders the same expression for every row. */
const cache = new Map<string, ReturnType<typeof parseFormula>>();
export function parseCached(expr: string): ReturnType<typeof parseFormula> {
  let hit = cache.get(expr);
  if (!hit) {
    if (cache.size >= 500) cache.clear();
    hit = parseFormula(expr);
    cache.set(expr, hit);
  }
  return hit;
}

export function formulaRefs(ast: Node): Ref[] {
  const out: Ref[] = [];
  const walk = (n: Node): void => {
    if (n.t === "ref") out.push(n.ref);
    else if (n.t === "neg") walk(n.e);
    else if (n.t === "bin") { walk(n.l); walk(n.r); }
    else if (n.t === "call") n.args.forEach(walk);
  };
  walk(ast);
  return out;
}

/**
 * Rewrites each {name} with map(name), keeping #start / #end ("lower" stores them as #start, "title" shows #Start).
 * Text inside quotes is left alone. The first error from map stops the rewrite.
 */
export function rewriteRefs(
  expr: string, map: (name: string) => string | { error: string }, partStyle: "lower" | "title" = "lower",
): { ok: true; expression: string } | { ok: false; error: string } {
  let out = "";
  let i = 0;
  while (i < expr.length) {
    const c = expr[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < expr.length && !(expr[j] === '"' && expr[j + 1] !== '"')) j += expr[j] === '"' ? 2 : 1;
      out += expr.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === "{") {
      const close = expr.indexOf("}", i + 1);
      if (close < 0) { out += expr.slice(i); break; }
      const ref = splitRef(expr.slice(i + 1, close));
      const mapped = map(ref.name);
      if (typeof mapped !== "string") return { ok: false, error: mapped.error };
      const part = ref.part ? `#${partStyle === "title" ? ref.part[0]!.toUpperCase() + ref.part.slice(1) : ref.part}` : "";
      out += `{${mapped}${part}}`;
      i = close + 1;
      continue;
    }
    out += c;
    i++;
  }
  return { ok: true, expression: out };
}

// ---- Evaluator ----

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: FValue): v is FDate => typeof v === "object" && v !== null;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const fromDayNumber = (n: number): FDate => ({ date: new Date(n * DAY_MS).toISOString().slice(0, 10) });
/** Trims floating point noise: 0.1 + 0.2 is 0.3. */
const clean = (n: number) => (Number.isFinite(n) ? Number(n.toPrecision(12)) : n);

function asDate(v: FValue): FDate | null {
  if (isDate(v)) return v;
  if (typeof v === "string" && ISO_DAY.test(v.trim()) && !Number.isNaN(dayNumber(v.trim()))) return { date: v.trim() };
  return null;
}

function toNumber(v: FValue): number {
  if (v === null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const s = v.trim();
    if (s === "") return 0;
    const n = Number(s.replace(/,/g, ""));
    if (Number.isFinite(n)) return n;
    throw new FormulaError(`"${s.length > 30 ? `${s.slice(0, 30)}…` : s}" is not a number`);
  }
  throw new FormulaError("A date can't be used as a number here (use DAYS)");
}

export function toText(v: FValue): string {
  if (v === null) return "";
  if (typeof v === "number") return String(clean(v));
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "string") return v;
  return v.date;
}

export function truthy(v: FValue): boolean {
  if (v === null) return false;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") return v !== "" && v.toUpperCase() !== "FALSE";
  if (typeof v === "boolean") return v;
  return true;
}

function compare(l: FValue, r: FValue): number {
  const ld = isDate(l) ? l : null;
  const rd = isDate(r) ? r : null;
  if (ld || rd) {
    const a = ld ?? asDate(l);
    const b = rd ?? asDate(r);
    if (a && b) return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    if (l === null || r === null) return l === null ? (r === null ? 0 : -1) : 1;
  }
  const numeric = (v: FValue) => v === null || typeof v === "number" || typeof v === "boolean";
  if (numeric(l) && numeric(r) && !(l === null && r === null)) return toNumber(l) - toNumber(r);
  const a = toText(l).toLowerCase();
  const b = toText(r).toLowerCase();
  return a < b ? -1 : a > b ? 1 : 0;
}

function round(x: number, digits: number, mode: "half" | "up" | "down"): number {
  const d = Math.trunc(digits);
  const f = 10 ** d;
  const scaled = clean(Math.abs(x) * f);
  const r = mode === "half" ? Math.round(scaled) : mode === "up" ? Math.ceil(scaled) : Math.floor(scaled);
  return clean((Math.sign(x) * r) / f);
}

export interface Env { ref(r: Ref): FValue; today: string }

export function evaluate(n: Node, env: Env): FValue {
  switch (n.t) {
    case "num": return n.v;
    case "str": return n.v;
    case "bool": return n.v;
    case "ref": return env.ref(n.ref);
    case "neg": return clean(-toNumber(evaluate(n.e, env)));
    case "bin": return binary(n.op, evaluate(n.l, env), evaluate(n.r, env));
    case "call": return call(n.fn, n.args, env);
  }
}

function binary(op: BinOp, l: FValue, r: FValue): FValue {
  switch (op) {
    case "+":
    case "-": {
      const ld = isDate(l) ? l : null;
      const rd = isDate(r) ? r : null;
      if (ld && rd) {
        if (op === "+") throw new FormulaError("Two dates can't be added");
        return dayNumber(ld.date) - dayNumber(rd.date);
      }
      if (ld) return r === null ? ld : fromDayNumber(dayNumber(ld.date) + (op === "+" ? 1 : -1) * toNumber(r));
      if (rd) {
        if (op === "-") throw new FormulaError("A date can't be subtracted from a number");
        return l === null ? rd : fromDayNumber(dayNumber(rd.date) + toNumber(l));
      }
      return clean(op === "+" ? toNumber(l) + toNumber(r) : toNumber(l) - toNumber(r));
    }
    case "*": return clean(toNumber(l) * toNumber(r));
    case "/": {
      const d = toNumber(r);
      if (d === 0) throw new FormulaError("Division by zero");
      return clean(toNumber(l) / d);
    }
    case "&": return toText(l) + toText(r);
    case "=": return compare(l, r) === 0;
    case "<>": return compare(l, r) !== 0;
    case "<": return compare(l, r) < 0;
    case ">": return compare(l, r) > 0;
    case "<=": return compare(l, r) <= 0;
    case ">=": return compare(l, r) >= 0;
  }
}

function call(fn: string, args: Node[], env: Env): FValue {
  const ev = (i: number) => evaluate(args[i]!, env);
  const all = () => args.map((a) => evaluate(a, env));
  switch (fn) {
    case "IF": return truthy(ev(0)) ? ev(1) : args.length > 2 ? ev(2) : null;
    case "AND": return args.every((a) => truthy(evaluate(a, env)));
    case "OR": return args.some((a) => truthy(evaluate(a, env)));
    case "NOT": return !truthy(ev(0));
    case "TODAY": return { date: env.today };
    case "DAYS": {
      const endRaw = ev(0);
      const startRaw = ev(1);
      if (endRaw === null || startRaw === null || endRaw === "" || startRaw === "") return null;
      const end = asDate(endRaw);
      const start = asDate(startRaw);
      if (!end || !start) throw new FormulaError("DAYS needs two dates");
      return dayNumber(end.date) - dayNumber(start.date);
    }
    case "ROUND":
    case "ROUNDUP":
    case "ROUNDDOWN":
      return round(toNumber(ev(0)), args.length > 1 ? toNumber(ev(1)) : 0, fn === "ROUND" ? "half" : fn === "ROUNDUP" ? "up" : "down");
    case "ABS": return Math.abs(toNumber(ev(0)));
    case "SUM": return clean(all().reduce<number>((s, v) => s + toNumber(v), 0));
    case "MIN":
    case "MAX":
    case "AVERAGE": {
      const nums = all().filter((v) => v !== null && v !== "").map(toNumber);
      if (nums.length === 0) return null;
      if (fn === "MIN") return Math.min(...nums);
      if (fn === "MAX") return Math.max(...nums);
      return clean(nums.reduce((s, v) => s + v, 0) / nums.length);
    }
    case "CONCATENATE": return all().map(toText).join("");
    default: throw new FormulaError(`Unknown function ${fn}`);
  }
}
