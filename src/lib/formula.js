export const COLS = 26;
export const ROWS = 100;

export const colName = (c) => String.fromCharCode(65 + c);
export const addr = (r, c) => `${colName(c)}${r + 1}`;

export function parseAddr(a) {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(a.toUpperCase());
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}

class FormulaError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|("(?:[^"]|"")*")|(\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)|([A-ZÀ-Ý][A-ZÀ-Ý0-9.]*)(?=\s*\()|(TRUE|FALSE|VERDADEIRO|FALSO)\b|(<=|>=|<>|[-+*/^&=<>(),;:%]))/iy;

function tokenize(src) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    if (/^\s*$/.test(src.slice(TOKEN.lastIndex))) break;
    const m = TOKEN.exec(src);
    if (!m) throw new FormulaError('#ERRO!');
    if (m[1]) out.push({ t: 'num', v: Number(m[1]) });
    else if (m[2]) out.push({ t: 'str', v: m[2].slice(1, -1).replace(/""/g, '"') });
    else if (m[3]) out.push({ t: 'ref', v: m[3].toUpperCase() });
    else if (m[4]) out.push({ t: 'fn', v: m[4].toUpperCase() });
    else if (m[5]) out.push({ t: 'bool', v: /^(TRUE|VERDADEIRO)$/i.test(m[5]) });
    else out.push({ t: 'op', v: m[6] === ';' ? ',' : m[6] });
  }
  return out;
}

const flat = (args) => args.flat(Infinity);
const nums = (args) => flat(args).filter((v) => typeof v === 'number');
const num = (v) => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === '' || v == null) return 0;
  const n = Number(String(v).replace(',', '.'));
  if (Number.isNaN(n)) throw new FormulaError('#VALOR!');
  return n;
};
const truthy = (v) => (typeof v === 'string' ? v !== '' : Boolean(v));

const FUNCS = {
  SUM: (a) => nums(a).reduce((s, v) => s + v, 0),
  AVERAGE: (a) => {
    const n = nums(a);
    if (!n.length) throw new FormulaError('#DIV/0!');
    return n.reduce((s, v) => s + v, 0) / n.length;
  },
  MIN: (a) => (nums(a).length ? Math.min(...nums(a)) : 0),
  MAX: (a) => (nums(a).length ? Math.max(...nums(a)) : 0),
  COUNT: (a) => nums(a).length,
  COUNTA: (a) => flat(a).filter((v) => v !== '' && v != null).length,
  IF: ([c, a, b]) => (truthy(c) ? a : (b ?? false)),
  AND: (a) => flat(a).every(truthy),
  OR: (a) => flat(a).some(truthy),
  NOT: ([v]) => !truthy(v),
  ROUND: ([v, d]) => {
    const f = 10 ** num(d ?? 0);
    return Math.round(num(v) * f) / f;
  },
  ABS: ([v]) => Math.abs(num(v)),
  SQRT: ([v]) => Math.sqrt(num(v)),
  POWER: ([a, b]) => num(a) ** num(b),
  MOD: ([a, b]) => num(a) % num(b),
  CONCAT: (a) => flat(a).join(''),
  LEN: ([v]) => String(v ?? '').length,
  UPPER: ([v]) => String(v ?? '').toUpperCase(),
  LOWER: ([v]) => String(v ?? '').toLowerCase(),
  TODAY: () => new Date().toLocaleDateString('pt-BR'),
};
// Portuguese names accepted while typing; files always store the English name.
const PT_NAMES = {
  SOMA: 'SUM',
  MEDIA: 'AVERAGE',
  MÉDIA: 'AVERAGE',
  MINIMO: 'MIN',
  MÍNIMO: 'MIN',
  MAXIMO: 'MAX',
  MÁXIMO: 'MAX',
  CONT: 'COUNT',
  'CONT.NÚM': 'COUNT',
  'CONT.NUM': 'COUNT',
  'CONT.VALORES': 'COUNTA',
  SE: 'IF',
  E: 'AND',
  OU: 'OR',
  NÃO: 'NOT',
  ARRED: 'ROUND',
  RAIZ: 'SQRT',
  POTÊNCIA: 'POWER',
  CONCATENAR: 'CONCAT',
  NÚM: 'LEN',
  MAIÚSCULA: 'UPPER',
  MINÚSCULA: 'LOWER',
  HOJE: 'TODAY',
};
for (const [pt, en] of Object.entries(PT_NAMES)) FUNCS[pt] = FUNCS[en];

/** Formula text (without "=") as a file stores it: English names, comma separators. */
export function toFileFormula(src) {
  return src.replace(/("(?:[^"]|"")*")|([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9.]*)(?=\s*\()|;/g, (m, str, fn) => {
    if (str) return str;
    if (fn) return PT_NAMES[fn.toUpperCase()] ?? fn.toUpperCase();
    return ',';
  });
}

function evaluateFormula(src, getValue) {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const expect = (v) => {
    if (!isOp(v)) throw new FormulaError('#ERRO!');
    i++;
  };

  function range(ref) {
    const [a, b] = ref.split(':').map(parseAddr);
    const out = [];
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++)
      for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) out.push(getValue(r, c));
    return out;
  }

  function primary() {
    const tk = toks[i++];
    if (!tk) throw new FormulaError('#ERRO!');
    if (tk.t === 'num' || tk.t === 'str' || tk.t === 'bool') return tk.v;
    if (tk.t === 'ref') {
      if (tk.v.includes(':')) return range(tk.v);
      const p = parseAddr(tk.v);
      return getValue(p.r, p.c);
    }
    if (tk.t === 'fn') {
      const fn = FUNCS[tk.v];
      if (!fn) throw new FormulaError('#NOME?');
      expect('(');
      const args = [];
      if (!isOp(')')) {
        args.push(comparison());
        while (isOp(',')) {
          i++;
          args.push(comparison());
        }
      }
      expect(')');
      return fn(args);
    }
    if (tk.v === '(') {
      const v = comparison();
      expect(')');
      return v;
    }
    if (tk.v === '-') return -num(unary());
    if (tk.v === '+') return num(unary());
    throw new FormulaError('#ERRO!');
  }

  function unary() {
    let v = primary();
    if (isOp('%')) {
      i++;
      v = num(v) / 100;
    }
    return v;
  }
  function power() {
    let v = unary();
    while (isOp('^')) {
      i++;
      v = num(v) ** num(unary());
    }
    return v;
  }
  function term() {
    let v = power();
    while (isOp('*') || isOp('/')) {
      const op = toks[i++].v;
      const r = num(power());
      if (op === '/' && r === 0) throw new FormulaError('#DIV/0!');
      v = op === '*' ? num(v) * r : num(v) / r;
    }
    return v;
  }
  function additive() {
    let v = term();
    while (isOp('+') || isOp('-')) {
      const op = toks[i++].v;
      v = op === '+' ? num(v) + num(term()) : num(v) - num(term());
    }
    return v;
  }
  function concat() {
    let v = additive();
    while (isOp('&')) {
      i++;
      v = `${v ?? ''}${additive() ?? ''}`;
    }
    return v;
  }
  function comparison() {
    let v = concat();
    while (['=', '<>', '<', '>', '<=', '>='].some(isOp)) {
      const op = toks[i++].v;
      const r = concat();
      const [a, b] = typeof v === 'number' || typeof r === 'number' ? [num(v), num(r)] : [String(v), String(r)];
      v = { '=': a === b, '<>': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[op];
    }
    return v;
  }

  const result = comparison();
  if (i < toks.length) throw new FormulaError('#ERRO!');
  return Array.isArray(result) ? result[0] : result;
}

export function literal(raw) {
  if (raw === '' || raw == null) return '';
  const n = Number(String(raw).replace(',', '.'));
  return !Number.isNaN(n) && /^\s*-?[\d.,]+(e[+-]?\d+)?\s*$/i.test(raw) ? n : raw;
}

export function computeSheet(cells) {
  const cache = new Map();
  const visiting = new Set();
  function getValue(r, c) {
    const key = addr(r, c);
    if (cache.has(key)) {
      const v = cache.get(key);
      if (v instanceof FormulaError) throw v;
      return v;
    }
    const raw = cells[key];
    if (raw == null || raw === '') return '';
    if (typeof raw !== 'string' || !raw.startsWith('=')) return literal(raw);
    if (visiting.has(key)) throw new FormulaError('#REF!');
    visiting.add(key);
    try {
      const v = evaluateFormula(raw.slice(1), getValue);
      cache.set(key, v ?? '');
      return v ?? '';
    } catch (e) {
      const err = e instanceof FormulaError ? e : new FormulaError('#ERRO!');
      cache.set(key, err);
      throw err;
    } finally {
      visiting.delete(key);
    }
  }
  return (r, c) => {
    try {
      return getValue(r, c);
    } catch (e) {
      return e instanceof FormulaError ? e.code : '#ERRO!';
    }
  };
}

export function display(v) {
  if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '#NÚM!';
    return Number.isInteger(v) ? v.toLocaleString('pt-BR') : v.toLocaleString('pt-BR', { maximumFractionDigits: 10 });
  }
  return String(v ?? '');
}
