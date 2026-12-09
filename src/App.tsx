import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play, Pause, Plus, ZoomIn, ZoomOut, Maximize2, Grid, Settings,
  Sun, Moon, Download, Upload, LayoutGrid, 
  Frame,  Pin, X, 
  AlertTriangle,  ChevronRight, ChevronDown, 
  PanelRightClose, PanelRightOpen, 
  CornerDownRight
} from 'lucide-react';

// ============================================================================
// 1. CONSTANTS, THEME TOKENS & PORT DEFINITIONS
// ============================================================================

const DEFAULT_COMMIT = '9a0ccca';
const PRESET_COMMITS = ['9a0ccca', '2f2c695', 'cd14db8'];
const GRID_SIZE = 20;
const STORAGE_KEY = 'nanoflow_workspace_v1';

const PORT_COLORS = {
  expr: '#6366f1',  // indigo
  num: '#10b981',   // emerald
  roots: '#f59e0b', // amber
  any: '#a855f7',   // violet
};

const CURVE_PALETTE = [
  '#818cf8', '#34d399', '#f59e0b', '#f472b6', '#38bdf8', '#a78bfa', '#fb7185'
];

const FRAME_THEMES = {
  indigo: { border: '#6366f1', bgDark: 'rgba(99,102,241,0.07)', bgLight: 'rgba(99,102,241,0.06)', text: '#818cf8' },
  emerald: { border: '#10b981', bgDark: 'rgba(16,185,129,0.07)', bgLight: 'rgba(16,185,129,0.06)', text: '#34d399' },
  amber: { border: '#f59e0b', bgDark: 'rgba(245,158,11,0.07)', bgLight: 'rgba(245,158,11,0.06)', text: '#fbbf24' },
  rose: { border: '#f43f5e', bgDark: 'rgba(244,63,94,0.07)', bgLight: 'rgba(244,63,94,0.06)', text: '#fb7185' },
  slate: { border: '#64748b', bgDark: 'rgba(100,116,139,0.09)', bgLight: 'rgba(100,116,139,0.07)', text: '#94a3b8' },
};

const NODE_META = {
  slider: {
    label: 'Slider',
    accent: '#10b981',
    defaultSize: { w: 260, h: 158 },
    inputs: [],
    outputs: [{ id: 'out', label: 'val', type: 'num' }],
  },
  expr: {
    label: 'Expression',
    accent: '#6366f1',
    defaultSize: { w: 280, h: 162 },
    inputs: [],
    outputs: [{ id: 'out', label: 'expr', type: 'expr' }],
  },
  cas: {
    label: 'CAS Block',
    accent: '#818cf8',
    defaultSize: { w: 320, h: 250 },
    inputs: [
      { id: 'in', label: 'expr', type: 'expr', accepts: ['expr'] },
      { id: 'var', label: 'var', type: 'num', accepts: ['num'] },
    ],
    outputs: [{ id: 'out', label: 'out', type: 'expr' }],
  },
  diff: {
    label: 'Differentiate',
    accent: '#38bdf8',
    defaultSize: { w: 290, h: 195 },
    inputs: [{ id: 'in', label: 'f(x)', type: 'expr', accepts: ['expr'] }],
    outputs: [{ id: 'out', label: "f'(x)", type: 'expr' }],
  },
  taylor: {
    label: 'Taylor Series',
    accent: '#f59e0b',
    defaultSize: { w: 310, h: 225 },
    inputs: [
      { id: 'in', label: 'f(x)', type: 'expr', accepts: ['expr'] },
      { id: 'center', label: 'center', type: 'num' },
    ],
    outputs: [{ id: 'out', label: 'T(x)', type: 'expr' }],
  },
  subst: {
    label: 'Substitute',
    accent: '#ec4899',
    defaultSize: { w: 290, h: 190 },
    inputs: [
      { id: 'in', label: 'expr', type: 'expr', accepts: ['expr'] },
      { id: 'val', label: 'val', type: 'num' },
    ],
    outputs: [{ id: 'out', label: 'out', type: 'expr' }],
  },
  reim: {
    label: 'Re / Im Split',
    accent: '#a855f7',
    defaultSize: { w: 290, h: 235 },
    inputs: [{ id: 'in', label: 'z', type: 'expr', accepts: ['expr'] }],
    outputs: [
      { id: 're', label: 'Re', type: 'expr' },
      { id: 'im', label: 'Im', type: 'expr' },
      { id: 'abs', label: '|z|', type: 'expr' },
      { id: 'conj', label: 'z*', type: 'expr' },
    ],
  },
  solve: {
    label: 'Solve',
    accent: '#f59e0b',
    defaultSize: { w: 330, h: 250 },
    inputs: [{ id: 'in', label: 'eq', type: 'expr' }],
    outputs: [{ id: 'roots', label: 'roots', type: 'roots' }],
  },
  plot: {
    label: 'Plot',
    accent: '#06b6d4',
    defaultSize: { w: 460, h: 370 },
    inputs: [
      { id: 'exprs', label: 'exprs', type: 'expr', multi: true },
      { id: 'roots', label: 'roots', type: 'roots', multi: true },
    ],
    outputs: [],
  },
  inspector: {
    label: 'Inspector',
    accent: '#a855f7',
    defaultSize: { w: 340, h: 290 },
    inputs: [{ id: 'in', label: 'any', type: 'any' }],
    outputs: [],
  },
  note: {
    label: 'Note',
    accent: '#64748b',
    defaultSize: { w: 310, h: 200 },
    inputs: [],
    outputs: [],
  },
};

function isPortCompatible(outType, inType, accepts) {
  if (accepts && !accepts.includes(outType)) return false;
  if (inType === 'any' || outType === 'any') return true;
  if (outType === inType) return true;
  if (outType === 'num' && inType === 'expr') return true;
  if (outType === 'expr' && inType === 'num') return true;
  return false;
}

function isValidSymbol(str) {
  return typeof str === 'string' && /^[a-z]+$/.test(str.trim());
}

function uid(prefix = 'n') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

// ============================================================================
// 2. KATEX LOADER & RENDERER COMPONENT
// ============================================================================

let katexModuleCache = null;
let katexLoadPromise = null;

function ensureKatexLoaded() {
  if (katexModuleCache) return Promise.resolve(katexModuleCache);
  if (!katexLoadPromise) {
    if (typeof document !== 'undefined' && !document.getElementById('katex-cdn-css')) {
      const link = document.createElement('link');
      link.id = 'katex-cdn-css';
      link.rel = 'stylesheet';
      link.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css';
      document.head.appendChild(link);
    }
    katexLoadPromise = import('https://esm.sh/katex@0.16.11')
      .then((mod) => {
        katexModuleCache = mod.default || mod;
        return katexModuleCache;
      })
      .catch(() => null);
  }
  return katexLoadPromise;
}

function KatexMath({ tex, displayMode = false, className = '' }) {
  const [katexLib, setKatexLib] = useState(katexModuleCache);

  useEffect(() => {
    if (!katexLib) {
      ensureKatexLoaded().then((k) => {
        if (k) setKatexLib(k);
      });
    }
  }, [katexLib]);

  const html = useMemo(() => {
    if (!tex) return '';
    if (!katexLib) return null;
    try {
      return katexLib.renderToString(String(tex), {
        displayMode,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return null;
    }
  }, [katexLib, tex, displayMode]);

  if (!html) {
    return <span className={`font-mono text-xs ${className}`}>{tex}</span>;
  }
  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// ============================================================================
// 3. NANOALGEBRA MATH ENGINE (AST, LATEX, DIFF, TAYLOR, SOLVE, NUMERIC/COMPLEX)
// ============================================================================

function formatDecimalNode(node) {
  const whole = BigInt(node.whole);
  const exp = Number(node.exponent);
  const sign = whole < BigInt(0) ? '-' : '';
  const digits = (whole < BigInt(0) ? -whole : whole).toString();
  if (exp === 0) return `${sign}${digits}`;
  if (exp > 0) return `${sign}${digits}${'0'.repeat(Math.min(exp, 20))}`;
  const pos = digits.length + exp;
  if (pos > 0) {
    return `${sign}${digits.slice(0, pos)}.${digits.slice(pos)}`;
  }
  return `${sign}0.${'0'.repeat(-pos)}${digits}`;
}

function astToInputString(node) {
  if (!node) return '0';
  switch (node.type) {
    case 'INTEGER': {
      const v = BigInt(node.value);
      return v < BigInt(0) ? `(${v.toString()})` : v.toString();
    }
    case 'FRACTION':
      return `((${node.numerator.toString()})/(${node.denominator.toString()}))`;
    case 'DECIMAL': {
      const s = formatDecimalNode(node);
      return s.startsWith('-') ? `(${s})` : s;
    }
    case 'SYMBOL':
      return node.name;
    case 'ADD':
      return `(${astToInputString(node.left)} + ${astToInputString(node.right)})`;
    case 'SUBTRACT':
      return `(${astToInputString(node.left)} - ${astToInputString(node.right)})`;
    case 'MULTIPLY':
      return `(${astToInputString(node.left)} * ${astToInputString(node.right)})`;
    case 'DIVIDE':
      return `(${astToInputString(node.left)} / ${astToInputString(node.right)})`;
    case 'MOD':
      return `(${astToInputString(node.left)} % ${astToInputString(node.right)})`;
    case 'POWER':
      return `(${astToInputString(node.left)} ^ ${astToInputString(node.right)})`;
    case 'FUNCTION':
      return `${node.name}(${node.args.map(astToInputString).join(', ')})`;
    case 'UNDEFINED':
      return 'undefined';
    default:
      return '0';
  }
}

function getPrecedence(node) {
  if (!node) return 10;
  switch (node.type) {
    case 'ADD':
    case 'SUBTRACT':
      return 1;
    case 'MULTIPLY':
    case 'DIVIDE':
    case 'MOD':
      return 2;
    case 'POWER':
      return 3;
    default:
      return 10;
  }
}

function astToLatex(node, parentPrec = 0) {
  if (!node) return '';
  const prec = getPrecedence(node);
  const wrap = (s) => (prec < parentPrec ? `\\left(${s}\\right)` : s);

  switch (node.type) {
    case 'INTEGER':
      return node.value.toString();
    case 'FRACTION': {
      const num = BigInt(node.numerator);
      const den = BigInt(node.denominator);
      if (num < BigInt(0)) return `-\\frac{${(-num).toString()}}{${den.toString()}}`;
      return `\\frac{${num.toString()}}{${den.toString()}}`;
    }
    case 'DECIMAL':
      return formatDecimalNode(node);
    case 'SYMBOL':
      if (node.name === 'pi') return '\\pi';
      return node.name;
    case 'ADD': {
      const l = astToLatex(node.left, 1);
      const r = astToLatex(node.right, 1);
      if (r.startsWith('-')) return wrap(`${l} - ${r.slice(1)}`);
      return wrap(`${l} + ${r}`);
    }
    case 'SUBTRACT': {
      const l = astToLatex(node.left, 1);
      const r = astToLatex(node.right, 2);
      return wrap(`${l} - ${r}`);
    }
    case 'MULTIPLY': {
      if (node.left.type === 'INTEGER' && BigInt(node.left.value) === BigInt(-1)) {
        return wrap(`-${astToLatex(node.right, 2)}`);
      }
      const l = astToLatex(node.left, 2);
      const r = astToLatex(node.right, 2);
      const implicit =
        (node.left.type === 'INTEGER' || node.left.type === 'FRACTION' || node.left.type === 'DECIMAL') &&
        (node.right.type === 'SYMBOL' || node.right.type === 'FUNCTION' || node.right.type === 'POWER');
      return wrap(implicit ? `${l}${r}` : `${l} \\cdot ${r}`);
    }
    case 'DIVIDE':
      return wrap(`\\frac{${astToLatex(node.left, 0)}}{${astToLatex(node.right, 0)}}`);
    case 'MOD':
      return wrap(`${astToLatex(node.left, 2)} \\bmod ${astToLatex(node.right, 2)}`);
    case 'POWER': {
      // Render x^(1/2) as \sqrt{x}
      if (
        node.right.type === 'FRACTION' &&
        BigInt(node.right.numerator) === BigInt(1) &&
        BigInt(node.right.denominator) === BigInt(2)
      ) {
        return `\\sqrt{${astToLatex(node.left, 0)}}`;
      }
      if (
        node.right.type === 'FRACTION' &&
        BigInt(node.right.numerator) === BigInt(1) &&
        BigInt(node.right.denominator) === BigInt(3)
      ) {
        return `\\sqrt[3]{${astToLatex(node.left, 0)}}`;
      }
      const base = astToLatex(node.left, 4);
      const exp = astToLatex(node.right, 0);
      return wrap(`${base}^{${exp}}`);
    }
    case 'FUNCTION': {
      const args = node.args.map((a) => astToLatex(a, 0));
      switch (node.name) {
        case 'sqrt': return `\\sqrt{${args[0]}}`;
        case 'cbrt': return `\\sqrt[3]{${args[0]}}`;
        case 'abs': return `\\left|${args[0]}\\right|`;
        case 'floor': return `\\lfloor ${args[0]} \\rfloor`;
        case 'ceil': return `\\lceil ${args[0]} \\rceil`;
        case 'conj': return `\\overline{${args[0]}}`;
        case 're': return `\\operatorname{Re}\\left(${args[0]}\\right)`;
        case 'im': return `\\operatorname{Im}\\left(${args[0]}\\right)`;
        case 'arg': return `\\arg\\left(${args[0]}\\right)`;
        case 'factorial': return `\\left(${args[0]}\\right)!`;
        case 'sin':
        case 'cos':
        case 'tan':
        case 'ln':
        case 'exp':
          return `\\${node.name}\\left(${args[0]}\\right)`;
        case 'log':
          if (args.length === 2) return `\\log_{${args[0]}}\\left(${args[1]}\\right)`;
          return `\\ln\\left(${args[0]}\\right)`;
        default:
          return `\\operatorname{${node.name}}\\left(${args.join(', ')}\\right)`;
      }
    }
    case 'UNDEFINED':
      return '\\text{undefined}';
    default:
      return '';
  }
}

function makeOpts(lib, complex = false) {
  return {
    functions: lib.functions,
    constants: lib.constants,
    complex,
  };
}

function substituteStringInAst(node, varExprMap) {
  if (!node) return '0';
  switch (node.type) {
    case 'SYMBOL':
      if (Object.prototype.hasOwnProperty.call(varExprMap, node.name)) {
        return `(${varExprMap[node.name]})`;
      }
      return node.name;
    case 'INTEGER':
    case 'FRACTION':
    case 'DECIMAL':
    case 'UNDEFINED':
      return astToInputString(node);
    case 'ADD':
      return `(${substituteStringInAst(node.left, varExprMap)} + ${substituteStringInAst(node.right, varExprMap)})`;
    case 'SUBTRACT':
      return `(${substituteStringInAst(node.left, varExprMap)} - ${substituteStringInAst(node.right, varExprMap)})`;
    case 'MULTIPLY':
      return `(${substituteStringInAst(node.left, varExprMap)} * ${substituteStringInAst(node.right, varExprMap)})`;
    case 'DIVIDE':
      return `(${substituteStringInAst(node.left, varExprMap)} / ${substituteStringInAst(node.right, varExprMap)})`;
    case 'MOD':
      return `(${substituteStringInAst(node.left, varExprMap)} % ${substituteStringInAst(node.right, varExprMap)})`;
    case 'POWER':
      return `(${substituteStringInAst(node.left, varExprMap)} ^ ${substituteStringInAst(node.right, varExprMap)})`;
    case 'FUNCTION':
      return `${node.name}(${node.args.map((a) => substituteStringInAst(a, varExprMap)).join(', ')})`;
    default:
      return '0';
  }
}

function substituteAndSimplify(lib, exprOrAst, varExprMap, complex = false) {
  const opts = makeOpts(lib, complex);
  const parsed = typeof exprOrAst === 'string'
    ? lib.parse(exprOrAst, { functions: lib.functions })
    : exprOrAst;
  const subStr = substituteStringInAst(parsed, varExprMap);
  return lib.simplify(subStr, opts);
}

function diffAstToString(node, v) {
  if (!node) return '0';
  switch (node.type) {
    case 'INTEGER':
    case 'FRACTION':
    case 'DECIMAL':
      return '0';
    case 'SYMBOL':
      return node.name === v ? '1' : '0';
    case 'ADD':
      return `(${diffAstToString(node.left, v)} + ${diffAstToString(node.right, v)})`;
    case 'SUBTRACT':
      return `(${diffAstToString(node.left, v)} - ${diffAstToString(node.right, v)})`;
    case 'MULTIPLY': {
      const f = astToInputString(node.left);
      const g = astToInputString(node.right);
      const df = diffAstToString(node.left, v);
      const dg = diffAstToString(node.right, v);
      return `((${df}) * (${g}) + (${f}) * (${dg}))`;
    }
    case 'DIVIDE': {
      const f = astToInputString(node.left);
      const g = astToInputString(node.right);
      const df = diffAstToString(node.left, v);
      const dg = diffAstToString(node.right, v);
      return `(((${df}) * (${g}) - (${f}) * (${dg})) / ((${g}) ^ 2))`;
    }
    case 'POWER': {
      const f = astToInputString(node.left);
      const g = astToInputString(node.right);
      const df = diffAstToString(node.left, v);
      const dg = diffAstToString(node.right, v);
      const hasVarInExp = astContainsSymbol(node.right, v);
      const hasVarInBase = astContainsSymbol(node.left, v);
      if (!hasVarInExp && !hasVarInBase) return '0';
      if (!hasVarInExp) {
        return `((${g}) * ((${f}) ^ ((${g}) - 1)) * (${df}))`;
      }
      if (!hasVarInBase) {
        return `(((${f}) ^ (${g})) * ln(${f}) * (${dg}))`;
      }
      return `(((${f}) ^ (${g})) * ((${dg}) * ln(${f}) + (${g}) * (${df}) / (${f})))`;
    }
    case 'FUNCTION': {
      const u = node.args[0];
      const uStr = astToInputString(u);
      const du = diffAstToString(u, v);
      switch (node.name) {
        case 'sin': return `(cos(${uStr}) * (${du}))`;
        case 'cos': return `((-1) * sin(${uStr}) * (${du}))`;
        case 'tan': return `((${du}) / (cos(${uStr}) ^ 2))`;
        case 'exp': return `(exp(${uStr}) * (${du}))`;
        case 'ln': return `((${du}) / (${uStr}))`;
        case 'log':
          if (node.args.length === 2) {
            const bStr = astToInputString(node.args[0]);
            const aStr = astToInputString(node.args[1]);
            const da = diffAstToString(node.args[1], v);
            return `((${da}) / ((${aStr}) * ln(${bStr})))`;
          }
          return `((${du}) / (${uStr}))`;
        case 'sqrt': return `((${du}) / (2 * sqrt(${uStr})))`;
        case 'cbrt': return `((${du}) / (3 * ((${uStr}) ^ (2/3))))`;
        case 'abs': return `(((${uStr}) / abs(${uStr})) * (${du}))`;
        default: return '0';
      }
    }
    default:
      return '0';
  }
}

function astContainsSymbol(node, v) {
  if (!node) return false;
  if (node.type === 'SYMBOL') return node.name === v;
  if (node.left && astContainsSymbol(node.left, v)) return true;
  if (node.right && astContainsSymbol(node.right, v)) return true;
  if (node.args) return node.args.some((a) => astContainsSymbol(a, v));
  return false;
}

function differentiateExpr(lib, ast, v = 'x', order = 1, complex = false) {
  const opts = makeOpts(lib, complex);
  const steps = [{
    title: 'Initial expression',
    latex: `f(${v}) = ${astToLatex(ast)}`,
  }];
  let current = ast;
  const n = Math.max(1, Math.min(6, Number(order) || 1));
  for (let i = 1; i <= n; i++) {
    const rawDiff = diffAstToString(current, v);
    current = lib.simplify(rawDiff, opts);
    steps.push({
      title: `Order ${i} derivative`,
      latex: `f^{(${i})}(${v}) = ${astToLatex(current)}`,
    });
  }
  return {
    ast: current,
    latex: astToLatex(current),
    text: lib.printNode(current),
    steps,
  };
}

function taylorExpandExpr(lib, ast, v = 'x', centerStr = '0', order = 3, complex = false) {
  const opts = makeOpts(lib, complex);
  const n = Math.max(0, Math.min(6, Number(order) || 3));
  const cNode = lib.simplify(String(centerStr || '0'), opts);
  const cInput = astToInputString(cNode);
  const steps = [{
    title: `Taylor expansion around ${v} = ${lib.printNode(cNode)}`,
    latex: `T_{${n}}(${v}) = \\sum_{k=0}^{${n}} \\frac{f^{(k)}(${astToLatex(cNode)})}{k!}(${v} - ${astToLatex(cNode)})^k`,
  }];

  let current = ast;
  let fact = BigInt(1);
  const terms = [];

  for (let k = 0; k <= n; k++) {
    if (k > 0) {
      fact *= BigInt(k);
      current = lib.simplify(diffAstToString(current, v), opts);
    }
    const atCenter = substituteAndSimplify(lib, current, { [v]: cInput }, complex);
    if (atCenter.type === 'UNDEFINED') continue;
    const atStr = astToInputString(atCenter);
    if (atStr !== '0') {
      const dx = cInput === '0' ? v : `(${v} - (${cInput}))`;
      const termStr = k === 0
        ? `(${atStr})`
        : k === 1
          ? `((${atStr}) * ${dx})`
          : `(((${atStr}) / ${fact.toString()}) * (${dx} ^ ${k}))`;
      terms.push(termStr);
      steps.push({
        title: `Term k = ${k}`,
        latex: `f^{(${k})}(${astToLatex(cNode)}) = ${astToLatex(atCenter)}`,
      });
    }
  }

  const combinedStr = terms.length > 0 ? terms.join(' + ') : '0';
  const polyAst = lib.simplify(combinedStr, opts);
  steps.push({
    title: 'Simplified Taylor polynomial',
    latex: `T_{${n}}(${v}) = ${astToLatex(polyAst)}`,
  });

  return {
    ast: polyAst,
    latex: astToLatex(polyAst),
    text: lib.printNode(polyAst),
    steps,
  };
}

// ============================================================================
// 4. NUMERIC & COMPLEX EVALUATORS
// ============================================================================

function factorialNum(n) {
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function evalNumeric(node, varsMap = {}) {
  if (!node) return NaN;
  switch (node.type) {
    case 'INTEGER':
      return Number(node.value);
    case 'FRACTION':
      return Number(node.numerator) / Number(node.denominator);
    case 'DECIMAL':
      return Number(node.whole) * 10 ** Number(node.exponent);
    case 'SYMBOL':
      if (Object.prototype.hasOwnProperty.call(varsMap, node.name)) return varsMap[node.name];
      if (node.name === 'e') return Math.E;
      if (node.name === 'pi') return Math.PI;
      return NaN;
    case 'ADD':
      return evalNumeric(node.left, varsMap) + evalNumeric(node.right, varsMap);
    case 'SUBTRACT':
      return evalNumeric(node.left, varsMap) - evalNumeric(node.right, varsMap);
    case 'MULTIPLY':
      return evalNumeric(node.left, varsMap) * evalNumeric(node.right, varsMap);
    case 'DIVIDE': {
      const d = evalNumeric(node.right, varsMap);
      return d === 0 ? NaN : evalNumeric(node.left, varsMap) / d;
    }
    case 'MOD': {
      const d = evalNumeric(node.right, varsMap);
      return d === 0 ? NaN : evalNumeric(node.left, varsMap) % d;
    }
    case 'POWER':
      return evalNumeric(node.left, varsMap) ** evalNumeric(node.right, varsMap);
    case 'FUNCTION': {
      const vals = node.args.map((a) => evalNumeric(a, varsMap));
      switch (node.name) {
        case 'sqrt': return Math.sqrt(vals[0]);
        case 'cbrt': return Math.cbrt(vals[0]);
        case 'abs': return Math.abs(vals[0]);
        case 'sin': return Math.sin(vals[0]);
        case 'cos': return Math.cos(vals[0]);
        case 'tan': return Math.tan(vals[0]);
        case 'ln': return Math.log(vals[0]);
        case 'log': return vals.length === 2 ? Math.log(vals[1]) / Math.log(vals[0]) : Math.log(vals[0]);
        case 'exp': return Math.exp(vals[0]);
        case 'floor': return Math.floor(vals[0]);
        case 'ceil': return Math.ceil(vals[0]);
        case 'factorial': return factorialNum(vals[0]);
        case 're': return vals[0];
        case 'im': return 0;
        case 'conj': return vals[0];
        case 'arg': return vals[0] >= 0 ? 0 : Math.PI;
        default: return NaN;
      }
    }
    default:
      return NaN;
  }
}

const cAdd = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
const cSub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
const cMul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cDiv = (a, b) => {
  const den = b.re * b.re + b.im * b.im;
  if (den === 0) return { re: NaN, im: NaN };
  return { re: (a.re * b.re + a.im * b.im) / den, im: (a.im * b.re - a.re * b.im) / den };
};
const cAbs = (z) => Math.hypot(z.re, z.im);
const cArg = (z) => Math.atan2(z.im, z.re);
const cExp = (z) => {
  const r = Math.exp(z.re);
  return { re: r * Math.cos(z.im), im: r * Math.sin(z.im) };
};
const cLn = (z) => ({ re: Math.log(cAbs(z)), im: cArg(z) });
const cPow = (a, b) => {
  if (a.re === 0 && a.im === 0) {
    if (b.re === 0 && b.im === 0) return { re: 1, im: 0 };
    return { re: 0, im: 0 };
  }
  return cExp(cMul(b, cLn(a)));
};

function evalComplex(node, varsMap = {}) {
  if (!node) return { re: NaN, im: NaN };
  switch (node.type) {
    case 'INTEGER':
      return { re: Number(node.value), im: 0 };
    case 'FRACTION':
      return { re: Number(node.numerator) / Number(node.denominator), im: 0 };
    case 'DECIMAL':
      return { re: Number(node.whole) * 10 ** Number(node.exponent), im: 0 };
    case 'SYMBOL':
      if (node.name === 'i') return { re: 0, im: 1 };
      if (node.name === 'e') return { re: Math.E, im: 0 };
      if (node.name === 'pi') return { re: Math.PI, im: 0 };
      if (Object.prototype.hasOwnProperty.call(varsMap, node.name)) {
        const val = varsMap[node.name];
        return typeof val === 'object' ? val : { re: Number(val), im: 0 };
      }
      return { re: NaN, im: NaN };
    case 'ADD':
      return cAdd(evalComplex(node.left, varsMap), evalComplex(node.right, varsMap));
    case 'SUBTRACT':
      return cSub(evalComplex(node.left, varsMap), evalComplex(node.right, varsMap));
    case 'MULTIPLY':
      return cMul(evalComplex(node.left, varsMap), evalComplex(node.right, varsMap));
    case 'DIVIDE':
      return cDiv(evalComplex(node.left, varsMap), evalComplex(node.right, varsMap));
    case 'POWER':
      return cPow(evalComplex(node.left, varsMap), evalComplex(node.right, varsMap));
    case 'FUNCTION': {
      const z = evalComplex(node.args[0], varsMap);
      switch (node.name) {
        case 'sqrt': return cPow(z, { re: 0.5, im: 0 });
        case 'cbrt': return cPow(z, { re: 1 / 3, im: 0 });
        case 'abs': return { re: cAbs(z), im: 0 };
        case 'arg': return { re: cArg(z), im: 0 };
        case 're': return { re: z.re, im: 0 };
        case 'im': return { re: z.im, im: 0 };
        case 'conj': return { re: z.re, im: -z.im };
        case 'exp': return cExp(z);
        case 'ln': return cLn(z);
        case 'log':
          if (node.args.length === 2) {
            return cDiv(cLn(evalComplex(node.args[1], varsMap)), cLn(z));
          }
          return cLn(z);
        case 'sin':
          return { re: Math.sin(z.re) * Math.cosh(z.im), im: Math.cos(z.re) * Math.sinh(z.im) };
        case 'cos':
          return { re: Math.cos(z.re) * Math.cosh(z.im), im: -Math.sin(z.re) * Math.sinh(z.im) };
        case 'tan': {
          const s = { re: Math.sin(z.re) * Math.cosh(z.im), im: Math.cos(z.re) * Math.sinh(z.im) };
          const c = { re: Math.cos(z.re) * Math.cosh(z.im), im: -Math.sin(z.re) * Math.sinh(z.im) };
          return cDiv(s, c);
        }
        default:
          return { re: NaN, im: NaN };
      }
    }
    default:
      return { re: NaN, im: NaN };
  }
}

// ============================================================================
// 5. SYMBOLIC + NUMERIC EQUATION SOLVER
// ============================================================================

function solveEquation(lib, rawExpr, v = 'x', complex = false) {
  const opts = makeOpts(lib, complex);
  const steps = [];
  const parts = String(rawExpr).split('=');
  const lhsStr = parts[0]?.trim() || '0';
  const rhsStr = parts.length > 1 ? parts.slice(1).join('=').trim() : '0';

  const exprStr = rhsStr === '0' ? `(${lhsStr})` : `(${lhsStr}) - (${rhsStr})`;
  const fAst = lib.simplify(exprStr, opts);

  steps.push({
    title: 'Move all terms to LHS = 0 & simplify',
    latex: `${astToLatex(fAst)} = 0`,
  });

  const makeRootObj = (rootAst, exact = true) => {
    const cVal = evalComplex(rootAst, {});
    const isReal = Math.abs(cVal.im) < 1e-9;
    return {
      ast: rootAst,
      latex: astToLatex(rootAst),
      text: lib.printNode(rootAst),
      numeric: isReal ? cVal.re : NaN,
      complex: cVal,
      exact,
    };
  };

  // Check if polynomial up to degree 2 via symbolic derivatives
  const d1 = lib.simplify(diffAstToString(fAst, v), opts);
  const d2 = lib.simplify(diffAstToString(d1, v), opts);
  const d3 = lib.simplify(diffAstToString(d2, v), opts);

  const isZero = (node) => node.type === 'INTEGER' && BigInt(node.value) === BigInt(0);

  // Degree 1: Linear ax + b = 0
  if (!isZero(d1) && isZero(d2)) {
    const aAst = substituteAndSimplify(lib, d1, { [v]: '0' }, complex);
    const bAst = substituteAndSimplify(lib, fAst, { [v]: '0' }, complex);
    steps.push({
      title: 'Identified Linear Equation',
      latex: `a = ${astToLatex(aAst)},\\quad b = ${astToLatex(bAst)}`,
    });
    const rootAst = lib.simplify(`(-(${astToInputString(bAst)})) / (${astToInputString(aAst)})`, opts);
    steps.push({
      title: 'Solve for variable',
      latex: `${v} = ${astToLatex(rootAst)}`,
    });
    return {
      canonicalLatex: `${astToLatex(fAst)} = 0`,
      roots: [makeRootObj(rootAst, true)],
      steps,
    };
  }

  // Degree 2: Quadratic ax^2 + bx + c = 0
  if (!isZero(d2) && isZero(d3)) {
    const aAst = lib.simplify(`(${astToInputString(substituteAndSimplify(lib, d2, { [v]: '0' }, complex))}) / 2`, opts);
    const bAst = substituteAndSimplify(lib, d1, { [v]: '0' }, complex);
    const cAst = substituteAndSimplify(lib, fAst, { [v]: '0' }, complex);
    const aStr = astToInputString(aAst);
    const bStr = astToInputString(bAst);
    const cStr = astToInputString(cAst);

    steps.push({
      title: 'Identified Quadratic Coefficients',
      latex: `a = ${astToLatex(aAst)},\\quad b = ${astToLatex(bAst)},\\quad c = ${astToLatex(cAst)}`,
    });

    const discAst = lib.simplify(`((${bStr})^2) - 4 * (${aStr}) * (${cStr})`, opts);
    const discStr = astToInputString(discAst);
    steps.push({
      title: 'Compute exact discriminant',
      latex: `\\Delta = b^2 - 4ac = ${astToLatex(discAst)}`,
    });

    const discNum = evalNumeric(discAst, {});
    if (!complex && Number.isFinite(discNum) && discNum < -1e-12) {
      steps.push({
        title: 'No real roots (Δ < 0)',
        latex: `\\Delta < 0 \\implies \\text{Switch to } \\mathbb{C} \\text{ domain for complex roots}`,
      });
      return {
        canonicalLatex: `${astToLatex(fAst)} = 0`,
        roots: [],
        steps,
      };
    }

    if (isZero(discAst)) {
      const rAst = lib.simplify(`(-(${bStr})) / (2 * (${aStr}))`, opts);
      steps.push({
        title: 'Double root (Δ = 0)',
        latex: `${v} = ${astToLatex(rAst)}`,
      });
      return {
        canonicalLatex: `${astToLatex(fAst)} = 0`,
        roots: [makeRootObj(rAst, true)],
        steps,
      };
    }

    const r1Ast = lib.simplify(`((-(${bStr})) - sqrt(${discStr})) / (2 * (${aStr}))`, opts);
    const r2Ast = lib.simplify(`((-(${bStr})) + sqrt(${discStr})) / (2 * (${aStr}))`, opts);
    steps.push({
      title: 'Apply quadratic formula & simplify radicals',
      latex: `${v}_1 = ${astToLatex(r1Ast)},\\quad ${v}_2 = ${astToLatex(r2Ast)}`,
    });
    return {
      canonicalLatex: `${astToLatex(fAst)} = 0`,
      roots: [makeRootObj(r1Ast, true), makeRootObj(r2Ast, true)],
      steps,
    };
  }

  // Fallback: Real numerical root finder via scan + bisection/Newton
  steps.push({
    title: 'Numerical root scan on [-20, 20]',
    latex: `\\text{Searching real sign changes of } ${astToLatex(fAst)} = 0`,
  });

  const roots = [];
  const fNum = (val) => evalNumeric(fAst, { [v]: val });
  const samples = 400;
  const lo = -20;
  const hi = 20;
  const step = (hi - lo) / samples;
  let prevX = lo;
  let prevY = fNum(prevX);

  for (let i = 1; i <= samples; i++) {
    const x = lo + i * step;
    const y = fNum(x);
    if (Number.isFinite(prevY) && Number.isFinite(y)) {
      if (Math.abs(y) < 1e-10) {
        if (!roots.some((r) => Math.abs(r.numeric - x) < 1e-3)) {
          const rounded = Number(x.toFixed(6));
          roots.push({
            ast: lib.simplify(String(rounded), opts),
            latex: `${rounded}`,
            text: `${rounded}`,
            numeric: rounded,
            complex: { re: rounded, im: 0 },
            exact: false,
          });
        }
      } else if (prevY * y < 0) {
        let a = prevX;
        let b = x;
        let fa = prevY;
        for (let iter = 0; iter < 50; iter++) {
          const m = (a + b) / 2;
          const fm = fNum(m);
          if (!Number.isFinite(fm)) break;
          if (Math.abs(fm) < 1e-12) { a = b = m; break; }
          if (fa * fm <= 0) { b = m; } else { a = m; fa = fm; }
        }
        const rootVal = Number(((a + b) / 2).toFixed(6));
        if (!roots.some((r) => Math.abs(r.numeric - rootVal) < 1e-3)) {
          roots.push({
            ast: lib.simplify(String(rootVal), opts),
            latex: `\\approx ${rootVal}`,
            text: `${rootVal}`,
            numeric: rootVal,
            complex: { re: rootVal, im: 0 },
            exact: false,
          });
        }
      }
    }
    prevX = x;
    prevY = y;
  }

  return {
    canonicalLatex: `${astToLatex(fAst)} = 0`,
    roots,
    steps,
  };
}

// ============================================================================
// 6. TEMPLATES (CALCULUS & TAYLOR LAB, COMPLEX PLANE, BLANK)
// ============================================================================

function getTemplate(name) {
  if (name === 'complex') {
    return {
      name: 'Complex Plane & Phasors',
      frames: [
        { id: 'fr_c1', title: 'Complex Parameters', x: 30, y: 40, w: 320, h: 400, color: 'emerald' },
        { id: 'fr_c2', title: 'Symbolic C Operations', x: 380, y: 40, w: 720, h: 460, color: 'indigo' },
        { id: 'fr_c3', title: 'Argand Plane Visualization', x: 1130, y: 40, w: 500, h: 460, color: 'amber' },
      ],
      nodes: [
        {
          id: 'sl_a', type: 'slider', x: 60, y: 90, w: 260, h: 155,
          data: { variable: 'a', value: 2, min: -5, max: 5, step: 0.5, playing: false },
        },
        {
          id: 'sl_b', type: 'slider', x: 60, y: 265, w: 260, h: 155,
          data: { variable: 'b', value: 1, min: -5, max: 5, step: 0.5, playing: false },
        },
        {
          id: 'cas_z', type: 'cas', x: 410, y: 90, w: 320, h: 210,
          data: { expr: '(a + b*i)^2 / (1 - i)', complex: true, mode: 'simplify', variable: 'x', order: 1, center: '0' },
        },
        {
          id: 'reim_1', type: 'reim', x: 770, y: 90, w: 300, h: 235,
          data: {},
        },
        {
          id: 'solve_c', type: 'solve', x: 410, y: 325, w: 320, h: 220,
          data: { expr: 'x^2 + 2*x + 5 = 0', variable: 'x', complex: true },
        },
        {
          id: 'plot_c', type: 'plot', x: 1155, y: 90, w: 450, h: 380,
          data: { mode: 'argand', showTangent: false, tangentX: 0 },
        },
      ],
      edges: [
        { id: 'e_c1', from: 'cas_z', fromPort: 'out', to: 'reim_1', toPort: 'in' },
        { id: 'e_c2', from: 'cas_z', fromPort: 'out', to: 'plot_c', toPort: 'exprs' },
        { id: 'e_c3', from: 'solve_c', fromPort: 'roots', to: 'plot_c', toPort: 'roots' },
      ],
      annotations: [
        { id: 'ann_c1', from: 'sl_a', to: 'cas_z', label: 'live scope a, b' },
      ],
    };
  }

  if (name === 'blank') {
    return {
      name: 'Blank Canvas',
      frames: [],
      nodes: [
        {
          id: 'expr_start', type: 'expr', x: 260, y: 200, w: 280, h: 162,
          data: { expr: 'sin(x) + cos(2*x)/2', complex: false },
        },
      ],
      edges: [],
      annotations: [],
    };
  }

  // Default: Calculus & Taylor Lab
  return {
    name: 'Calculus & Taylor Lab',
    frames: [
      { id: 'fr_1', title: '1. Parameters & Function', x: 30, y: 40, w: 660, h: 430, color: 'emerald' },
      { id: 'fr_2', title: '2. Symbolic Branches (Diff · Taylor · Solve)', x: 720, y: 40, w: 370, h: 720, color: 'indigo' },
      { id: 'fr_3', title: '3. Multi-Input Plot & Inspector', x: 1120, y: 40, w: 520, h: 720, color: 'amber' },
    ],
    nodes: [
      {
        id: 'note_1', type: 'note', x: 55, y: 495, w: 610, h: 195,
        data: {
          editing: false,
          content: '### Calculus & Taylor Lab\nDrag sliders **$a$** and **$x_o$** to watch the symbolic derivative $f\'(x)$, Taylor polynomial $T_n(x)$, and exact radical roots update live.\n- **Multi-Input Plot**: overlays $f(x)$, $f\'(x)$, $T_n(x)$, and exact roots\n- **Click any node** to inspect its BigInt AST & derivation steps',
        },
      },
      {
        id: 'sl_a', type: 'slider', x: 55, y: 95, w: 260, h: 158,
        data: { variable: 'a', value: 4, min: -6, max: 8, step: 0.5, playing: false },
      },
      {
        id: 'sl_xo', type: 'slider', x: 55, y: 280, w: 260, h: 158,
        data: { variable: 'xo', value: 1, min: -4, max: 4, step: 0.25, playing: false },
      },
      {
        id: 'cas_f', type: 'cas', x: 355, y: 150, w: 310, h: 225,
        data: { expr: 'x^2 - a*x + 2', complex: false, mode: 'simplify', variable: 'x', order: 1, center: '0' },
      },
      {
        id: 'diff_1', type: 'diff', x: 750, y: 90, w: 310, h: 190,
        data: { variable: 'x', order: 1 },
      },
      {
        id: 'taylor_1', type: 'taylor', x: 750, y: 305, w: 310, h: 210,
        data: { variable: 'x', center: '1', order: 2 },
      },
      {
        id: 'solve_1', type: 'solve', x: 750, y: 540, w: 310, h: 200,
        data: { expr: '', variable: 'x', complex: false },
      },
      {
        id: 'plot_1', type: 'plot', x: 1145, y: 90, w: 470, h: 365,
        data: { mode: 'cartesian', showTangent: true, tangentX: 1 },
      },
      {
        id: 'insp_1', type: 'inspector', x: 1145, y: 475, w: 470, h: 265,
        data: { tab: 'ast' },
      },
    ],
    edges: [
      { id: 'e1', from: 'cas_f', fromPort: 'out', to: 'diff_1', toPort: 'in' },
      { id: 'e2', from: 'cas_f', fromPort: 'out', to: 'taylor_1', toPort: 'in' },
      { id: 'e3', from: 'sl_xo', fromPort: 'out', to: 'taylor_1', toPort: 'center' },
      { id: 'e4', from: 'cas_f', fromPort: 'out', to: 'solve_1', toPort: 'in' },
      { id: 'e5', from: 'cas_f', fromPort: 'out', to: 'plot_1', toPort: 'exprs' },
      { id: 'e6', from: 'diff_1', fromPort: 'out', to: 'plot_1', toPort: 'exprs' },
      { id: 'e7', from: 'taylor_1', fromPort: 'out', to: 'plot_1', toPort: 'exprs' },
      { id: 'e8', from: 'solve_1', fromPort: 'roots', to: 'plot_1', toPort: 'roots' },
      { id: 'e9', from: 'solve_1', fromPort: 'roots', to: 'insp_1', toPort: 'in' },
    ],
    annotations: [],
  };
}

// ============================================================================
// 7. GRAPH TOPOLOGY, CYCLE DETECTION & DAG AUTO-ARRANGE
// ============================================================================

function wouldCreateCycle(nodes, edges, fromId, toId) {
  if (fromId === toId) return true;
  const adj = new Map();
  nodes.forEach((n) => adj.set(n.id, []));
  edges.forEach((e) => {
    if (adj.has(e.from)) adj.get(e.from).push(e.to);
  });
  if (adj.has(fromId)) adj.get(fromId).push(toId);

  const visited = new Set();
  const stack = [toId];
  while (stack.length > 0) {
    const curr = stack.pop();
    if (curr === fromId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const nxt of adj.get(curr) || []) {
      stack.push(nxt);
    }
  }
  return false;
}

function topoSort(nodes, edges) {
  const inDeg = new Map();
  const adj = new Map();
  nodes.forEach((n) => {
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  });
  edges.forEach((e) => {
    if (adj.has(e.from) && inDeg.has(e.to)) {
      adj.get(e.from).push(e.to);
      inDeg.set(e.to, inDeg.get(e.to) + 1);
    }
  });
  const queue = [];
  inDeg.forEach((deg, id) => {
    if (deg === 0) queue.push(id);
  });
  const order = [];
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const nxt of adj.get(id) || []) {
      inDeg.set(nxt, inDeg.get(nxt) - 1);
      if (inDeg.get(nxt) === 0) queue.push(nxt);
    }
  }
  // Append any cyclic nodes at the end for iterative mode
  nodes.forEach((n) => {
    if (!order.includes(n.id)) order.push(n.id);
  });
  return order;
}

function autoArrangeDAG(nodes, edges) {
  const layer = new Map();
  const inDeg = new Map();
  const adj = new Map();
  nodes.forEach((n) => {
    layer.set(n.id, 0);
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  });
  edges.forEach((e) => {
    if (adj.has(e.from) && inDeg.has(e.to)) {
      adj.get(e.from).push(e.to);
      inDeg.set(e.to, inDeg.get(e.to) + 1);
    }
  });
  const queue = [];
  inDeg.forEach((d, id) => { if (d === 0) queue.push(id); });
  while (queue.length > 0) {
    const id = queue.shift();
    const curL = layer.get(id);
    for (const nxt of adj.get(id) || []) {
      layer.set(nxt, Math.max(layer.get(nxt), curL + 1));
      inDeg.set(nxt, inDeg.get(nxt) - 1);
      if (inDeg.get(nxt) === 0) queue.push(nxt);
    }
  }
  const byLayer = new Map();
  nodes.forEach((n) => {
    const l = layer.get(n.id) || 0;
    if (!byLayer.has(l)) byLayer.set(l, []);
    byLayer.get(l).push(n);
  });

  const updated = [...nodes];
  let xCursor = 60;
  const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
  sortedLayers.forEach((l) => {
    const group = byLayer.get(l);
    let yCursor = 80;
    let maxW = 280;
    group.forEach((n) => {
      const idx = updated.findIndex((u) => u.id === n.id);
      if (idx !== -1) {
        updated[idx] = { ...updated[idx], x: xCursor, y: yCursor };
        yCursor += (n.h || 200) + 40;
        maxW = Math.max(maxW, n.w || 280);
      }
    });
    xCursor += maxW + 80;
  });
  return updated;
}

// ============================================================================
// 8. SUB-COMPONENTS: AST TREE VIEW, MARKDOWN+KATEX NOTE, INTERACTIVE PLOT
// ============================================================================

function AstTreeNode({ node, depth = 0, dark }) {
  const [open, setOpen] = useState(depth < 3);
  if (!node) return <span className="text-xs opacity-50">null</span>;

  const isLeaf = ['INTEGER', 'DECIMAL', 'FRACTION', 'SYMBOL', 'UNDEFINED'].includes(node.type);
  const badgeColor = {
    INTEGER: 'bg-emerald-500/20 text-emerald-400',
    FRACTION: 'bg-teal-500/20 text-teal-400',
    DECIMAL: 'bg-cyan-500/20 text-cyan-400',
    SYMBOL: 'bg-indigo-500/20 text-indigo-400',
    FUNCTION: 'bg-amber-500/20 text-amber-400',
    ADD: 'bg-violet-500/20 text-violet-400',
    SUBTRACT: 'bg-violet-500/20 text-violet-400',
    MULTIPLY: 'bg-sky-500/20 text-sky-400',
    DIVIDE: 'bg-sky-500/20 text-sky-400',
    POWER: 'bg-rose-500/20 text-rose-400',
    MOD: 'bg-pink-500/20 text-pink-400',
  }[node.type] || 'bg-slate-500/20 text-slate-400';

  let summary = '';
  if (node.type === 'INTEGER') summary = `${node.value.toString()}n`;
  else if (node.type === 'FRACTION') summary = `${node.numerator.toString()}n / ${node.denominator.toString()}n`;
  else if (node.type === 'DECIMAL') summary = formatDecimalNode(node);
  else if (node.type === 'SYMBOL') summary = `"${node.name}"`;
  else if (node.type === 'FUNCTION') summary = `${node.name}(...)`;

  return (
    <div className="font-mono text-[11px] select-text">
      <div
        className={`flex items-center gap-1.5 py-0.5 rounded px-1 ${!isLeaf ? 'cursor-pointer hover:bg-white/5' : ''}`}
        onClick={() => !isLeaf && setOpen((o) => !o)}
      >
        {!isLeaf ? (
          open ? <ChevronDown className="w-3 h-3 opacity-60" /> : <ChevronRight className="w-3 h-3 opacity-60" />
        ) : (
          <span className="w-3" />
        )}
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${badgeColor}`}>
          {node.type}
        </span>
        {summary && <span className={dark ? 'text-slate-200' : 'text-slate-700'}>{summary}</span>}
      </div>
      {!isLeaf && open && (
        <div className={`ml-3 pl-2 border-l ${dark ? 'border-slate-700/70' : 'border-slate-300'}`}>
          {node.left && (
            <div className="flex items-start gap-1">
              <span className="opacity-45 text-[10px] mt-1">L:</span>
              <AstTreeNode node={node.left} depth={depth + 1} dark={dark} />
            </div>
          )}
          {node.right && (
            <div className="flex items-start gap-1">
              <span className="opacity-45 text-[10px] mt-1">R:</span>
              <AstTreeNode node={node.right} depth={depth + 1} dark={dark} />
            </div>
          )}
          {node.args && node.args.map((arg, idx) => (
            <div key={idx} className="flex items-start gap-1">
              <span className="opacity-45 text-[10px] mt-1">[{idx}]:</span>
              <AstTreeNode node={arg} depth={depth + 1} dark={dark} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RichNoteRenderer({ content, dark }) {
  const lines = String(content || '').split('\n');
  const renderInline = (text) => {
    const tokens = text.split(/(\$\$[^$]+\$\$|\$[^$]+\$|\*\*[^*]+\*\*)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith('$$') && tok.endsWith('$$')) {
        return <KatexMath key={i} tex={tok.slice(2, -2)} displayMode />;
      }
      if (tok.startsWith('$') && tok.endsWith('$')) {
        return <KatexMath key={i} tex={tok.slice(1, -1)} />;
      }
      if (tok.startsWith('**') && tok.endsWith('**')) {
        return <strong key={i} className="font-semibold">{tok.slice(2, -2)}</strong>;
      }
      return <span key={i}>{tok}</span>;
    });
  };

  return (
    <div className={`space-y-1.5 text-xs leading-relaxed ${dark ? 'text-slate-200' : 'text-slate-700'}`}>
      {lines.map((line, i) => {
        if (line.startsWith('### ')) {
          return <h3 key={i} className="text-sm font-bold tracking-tight">{renderInline(line.slice(4))}</h3>;
        }
        if (line.startsWith('## ')) {
          return <h2 key={i} className="text-base font-bold tracking-tight">{renderInline(line.slice(3))}</h2>;
        }
        if (line.startsWith('- ')) {
          return (
            <div key={i} className="flex items-start gap-1.5 pl-1">
              <span className="text-indigo-400 mt-0.5">•</span>
              <div>{renderInline(line.slice(2))}</div>
            </div>
          );
        }
        if (!line.trim()) return <div key={i} className="h-1" />;
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function InteractivePlotCanvas({ exprItems, rootItems, mode, showTangent, tangentX, dark }) {
  const canvasRef = useRef(null);
  const [view, setView] = useState({ cx: 0, cy: 0, scale: 38 });
  const [hover, setHover] = useState(null);
  const dragRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = dark ? '#0b0f19' : '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    const toScreenX = (x) => w / 2 + (x - view.cx) * view.scale;
    const toScreenY = (y) => h / 2 - (y - view.cy) * view.scale;
    const toWorldX = (sx) => view.cx + (sx - w / 2) / view.scale;
    const toWorldY = (sy) => view.cy - (sy - h / 2) / view.scale;

    // Grid lines
    const rawStep = 60 / view.scale;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const gridStep = rawStep / mag < 2 ? mag : rawStep / mag < 5 ? 2 * mag : 5 * mag;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.1)' : 'rgba(100,116,139,0.14)';
    ctx.lineWidth = 1;
    const minX = Math.floor(toWorldX(0) / gridStep) * gridStep;
    const maxX = Math.ceil(toWorldX(w) / gridStep) * gridStep;
    const minY = Math.floor(toWorldY(h) / gridStep) * gridStep;
    const maxY = Math.ceil(toWorldY(0) / gridStep) * gridStep;

    ctx.beginPath();
    for (let x = minX; x <= maxX; x += gridStep) {
      const sx = toScreenX(x);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (let y = minY; y <= maxY; y += gridStep) {
      const sy = toScreenY(y);
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();

    // Axes
    const ax = toScreenX(0);
    const ay = toScreenY(0);
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.4)' : 'rgba(71,85,105,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ax >= 0 && ax <= w) { ctx.moveTo(ax, 0); ctx.lineTo(ax, h); }
    if (ay >= 0 && ay <= h) { ctx.moveTo(0, ay); ctx.lineTo(w, ay); }
    ctx.stroke();

    // Axis ticks & labels
    ctx.fillStyle = dark ? '#64748b' : '#475569';
    ctx.font = '10px ui-monospace, monospace';
    for (let x = minX; x <= maxX; x += gridStep) {
      if (Math.abs(x) < 1e-9) continue;
      const sx = toScreenX(x);
      ctx.fillText(Number(x.toFixed(2)).toString(), sx + 3, Math.min(h - 6, Math.max(12, ay + 12)));
    }
    for (let y = minY; y <= maxY; y += gridStep) {
      if (Math.abs(y) < 1e-9) continue;
      const sy = toScreenY(y);
      const label = mode === 'argand' ? `${Number(y.toFixed(2))}i` : Number(y.toFixed(2)).toString();
      ctx.fillText(label, Math.min(w - 28, Math.max(4, ax + 5)), sy - 3);
    }

    if (mode === 'cartesian') {
      // Plot curves
      exprItems.forEach((item, idx) => {
        if (!item.ast) return;
        const color = CURVE_PALETTE[idx % CURVE_PALETTE.length];
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        let started = false;
        let prevSy = null;
        for (let px = 0; px <= w; px += 2) {
          const wx = toWorldX(px);
          const wy = evalNumeric(item.ast, { x: wx });
          if (!Number.isFinite(wy) || Math.abs(wy) > 1e5) {
            started = false;
            prevSy = null;
            continue;
          }
          const sy = toScreenY(wy);
          if (prevSy !== null && Math.abs(sy - prevSy) > h * 1.5) {
            started = false;
          }
          if (!started) {
            ctx.moveTo(px, sy);
            started = true;
          } else {
            ctx.lineTo(px, sy);
          }
          prevSy = sy;
        }
        ctx.stroke();
      });

      // Optional tangent line on first curve
      if (showTangent && exprItems[0]?.ast) {
        const f0 = exprItems[0].ast;
        const x0 = Number(tangentX) || 0;
        const y0 = evalNumeric(f0, { x: x0 });
        const eps = 1e-5;
        const slope = (evalNumeric(f0, { x: x0 + eps }) - evalNumeric(f0, { x: x0 - eps })) / (2 * eps);
        if (Number.isFinite(y0) && Number.isFinite(slope)) {
          ctx.strokeStyle = '#fb7185';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          const xL = toWorldX(0);
          const xR = toWorldX(w);
          ctx.moveTo(0, toScreenY(y0 + slope * (xL - x0)));
          ctx.lineTo(w, toScreenY(y0 + slope * (xR - x0)));
          ctx.stroke();
          ctx.setLineDash([]);

          // Point
          ctx.fillStyle = '#fb7185';
          ctx.beginPath();
          ctx.arc(toScreenX(x0), toScreenY(y0), 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Root markers on x-axis
      rootItems.forEach((r) => {
        if (!Number.isFinite(r.numeric)) return;
        const sx = toScreenX(r.numeric);
        const sy = toScreenY(0);
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = dark ? '#0b0f19' : '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    } else {
      // Argand Complex Plane
      // Plot complex expression values as phasor vectors
      exprItems.forEach((item, idx) => {
        if (!item.ast) return;
        const z = evalComplex(item.ast, {});
        if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) return;
        const color = CURVE_PALETTE[idx % CURVE_PALETTE.length];
        const sx = toScreenX(z.re);
        const sy = toScreenY(z.im);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(sx, sy);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
      });

      // Plot complex roots
      rootItems.forEach((r) => {
        if (!r.complex || !Number.isFinite(r.complex.re) || !Number.isFinite(r.complex.im)) return;
        const sx = toScreenX(r.complex.re);
        const sy = toScreenY(r.complex.im);
        ctx.strokeStyle = 'rgba(245,158,11,0.5)';
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Hover crosshair
    if (hover) {
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hover.sx, 0); ctx.lineTo(hover.sx, h);
      ctx.moveTo(0, hover.sy); ctx.lineTo(w, hover.sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [exprItems, rootItems, mode, showTangent, tangentX, view, hover, dark]);

  const handlePointerDown = (e) => {
    e.stopPropagation();
    dragRef.current = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wx = view.cx + (sx - rect.width / 2) / view.scale;
    const wy = view.cy - (sy - rect.height / 2) / view.scale;
    setHover({ sx, sy, wx, wy });

    if (dragRef.current) {
      const { x, y, cx, cy } = dragRef.current;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      setView((v) => ({
        ...v,
        cx: cx - dx / v.scale,
        cy: cy + dy / v.scale,
      }));
    }
  };

  const handlePointerUp = (e) => {
    e.stopPropagation();
    dragRef.current = null;
  };

  const handleWheel = (e) => {
    e.stopPropagation();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setView((v) => ({ ...v, scale: Math.max(8, Math.min(240, v.scale * factor)) }));
  };

  return (
    <div className="relative w-full h-full flex flex-col">
      <div className="relative flex-1 min-h-[160px] rounded-lg overflow-hidden border border-slate-500/20">
        <canvas
          ref={canvasRef}
          className="w-full h-full block cursor-crosshair"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => { dragRef.current = null; setHover(null); }}
          onWheel={handleWheel}
        />
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setView({ cx: 0, cy: 0, scale: 38 })}
          title="Reset Plot View"
          className="absolute top-2 right-2 px-1.5 py-1 rounded text-[10px] font-mono bg-slate-900/70 text-slate-200 hover:bg-slate-800 border border-white/10"
        >
          Reset
        </button>
        {hover && (
          <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded text-[10px] font-mono bg-slate-900/80 text-slate-200 pointer-events-none">
            {mode === 'argand'
              ? `z = ${hover.wx.toFixed(2)} ${hover.wy >= 0 ? '+' : '-'} ${Math.abs(hover.wy).toFixed(2)}i`
              : `(${hover.wx.toFixed(2)}, ${hover.wy.toFixed(2)})`}
          </div>
        )}
      </div>
      {exprItems.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-1.5 max-h-12 overflow-y-auto">
          {exprItems.map((it, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-500/10"
            >
              <span className="w-2 h-2 rounded-full" style={{ background: CURVE_PALETTE[idx % CURVE_PALETTE.length] }} />
              {it.label || it.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 9. MAIN APPLICATION COMPONENT: NANOFLOW
// ============================================================================

export default function App() {
  // Theme & UI state
  const [dark, setDark] = useState(true);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [showMinimap, setShowMinimap] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const [annotateMode, setAnnotateMode] = useState(false);
  const [annotateFrom, setAnnotateFrom] = useState(null);
  const [toast, setToast] = useState(null);

  // Graph settings
  const [settings, setSettings] = useState({
    allowCycles: false,
    scopeMode: 'hybrid', // 'hybrid' | 'explicit'
  });

  // Dynamic nanoalgebra loader
  const initialCommit = useMemo(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('commit');
      if (p && p.length === 7) return p;
    } catch {}
    return DEFAULT_COMMIT;
  }, []);

  const [commit, setCommit] = useState(initialCommit);
  const [commitInput, setCommitInput] = useState(initialCommit);
  const [libState, setLibState] = useState({ status: 'loading', lib: null, error: null });

  const loadLibrary = useCallback(async (hash) => {
    const clean = hash.trim();
    if (clean.length !== 7) {
      setToast({ type: 'error', text: 'Commit hash must be exactly 7 characters.' });
      return;
    }
    setLibState({ status: 'loading', lib: null, error: null });
    try {
      const mod = await import(`https://esm.sh/gh/picocalc/nanoalgebra@${clean}`);
      setLibState({ status: 'ready', lib: mod, error: null });
      setCommit(clean);
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('commit', clean);
        window.history.replaceState({}, '', url.toString());
      } catch {}
    } catch (err) {
      setLibState({ status: 'error', lib: null, error: err?.message || 'Failed to load nanoalgebra' });
    }
  }, []);

  useEffect(() => {
    loadLibrary(initialCommit);
    ensureKatexLoaded();
  }, [initialCommit, loadLibrary]);

  // Workspace state (loaded from localStorage or default template)
  const initialWorkspace = useMemo(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) return parsed;
      }
    } catch {}
    return getTemplate('calculus');
  }, []);

  const [nodes, setNodes] = useState(initialWorkspace.nodes);
  const [edges, setEdges] = useState(initialWorkspace.edges);
  const [frames, setFrames] = useState(initialWorkspace.frames || []);
  const [annotations, setAnnotations] = useState(initialWorkspace.annotations || []);
  const [selectedId, setSelectedId] = useState(initialWorkspace.nodes[3]?.id || null);
  const [dockTab, setDockTab] = useState('ast');

  // Auto-persist workspace
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ nodes, edges, frames, annotations }));
    } catch {}
  }, [nodes, edges, frames, annotations]);

  // Toast auto-clear
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Slider animation loop
  useEffect(() => {
    const playingIds = nodes.filter((n) => n.type === 'slider' && n.data.playing).map((n) => n.id);
    if (playingIds.length === 0) return;
    const interval = setInterval(() => {
      setNodes((prev) =>
        prev.map((n) => {
          if (n.type !== 'slider' || !n.data.playing) return n;
          const step = Number(n.data.step) || 0.25;
          const min = Number(n.data.min);
          const max = Number(n.data.max);
          let next = Number(n.data.value) + step * 0.5;
          if (next > max) next = min;
          return { ...n, data: { ...n.data, value: Number(next.toFixed(4)) } };
        })
      );
    }, 60);
    return () => clearInterval(interval);
  }, [nodes]);

  // Viewport (pan & zoom)
  const [vp, setVp] = useState({ x: 20, y: 20, zoom: 0.78 });
  const canvasWrapRef = useRef(null);
  const panRef = useRef(null);
  const dragNodeRef = useRef(null);
  const dragFrameRef = useRef(null);
  const resizeRef = useRef(null);
  const [wiring, setWiring] = useState(null); // { fromId, fromPort, fromType, mx, my }
  const [hoveredEdgeId, setHoveredEdgeId] = useState(null);
  const [quickAdd, setQuickAdd] = useState(null); // { sx, sy, wx, wy }

  // ============================================================================
  // 10. REACTIVE GRAPH EVALUATION ENGINE
  // ============================================================================

  const evalResults = useMemo(() => {
    const results = {};
    const lib = libState.lib;
    if (!lib) return { results, globalScope: {} };

    // Build global scope from sliders (for Hybrid mode)
    const globalScope = {};
    nodes.forEach((n) => {
      if (n.type === 'slider' && isValidSymbol(n.data.variable)) {
        globalScope[n.data.variable.trim()] = String(n.data.value);
      }
    });

    const order = topoSort(nodes, edges);
    const passes = settings.allowCycles ? 2 : 1;

    for (let pass = 0; pass < passes; pass++) {
      for (const id of order) {
        const node = nodes.find((n) => n.id === id);
        if (!node) continue;

        const inEdges = edges.filter((e) => e.to === id);
        const getIn = (portId) => {
          const edge = inEdges.find((e) => e.toPort === portId);
          if (!edge) return null;
          const src = results[edge.from];
          if (!src) return null;
          if (src.ports && src.ports[edge.fromPort]) return src.ports[edge.fromPort];
          return src;
        };
        const getAllIn = (portId) =>
          inEdges
            .filter((e) => e.toPort === portId)
            .map((e) => {
              const src = results[e.from];
              if (!src) return null;
              return (src.ports && src.ports[e.fromPort]) || src;
            })
            .filter(Boolean);

        const scopeVars = settings.scopeMode === 'hybrid' ? { ...globalScope } : {};

        try {
          if (node.type === 'slider') {
            const valStr = String(node.data.value);
            const ast = lib.simplify(valStr, makeOpts(lib, false));
            results[id] = {
              ast,
              latex: astToLatex(ast),
              text: lib.printNode(ast),
              numeric: Number(node.data.value),
              label: `${node.data.variable} = ${valStr}`,
              scope: scopeVars,
            };
          } else if (node.type === 'expr') {
            const ast = substituteAndSimplify(lib, node.data.expr || '0', scopeVars, !!node.data.complex);
            results[id] = {
              ast,
              latex: astToLatex(ast),
              text: lib.printNode(ast),
              numeric: evalNumeric(ast, {}),
              complex: evalComplex(ast, {}),
              scope: scopeVars,
            };
          } else if (node.type === 'cas') {
            const wiredIn = getIn('in');
            const wiredVar = getIn('var');
            const inSrc = inEdges.find((e) => e.toPort === 'in');
            const varSrc = inEdges.find((e) => e.toPort === 'var');
            const inSrcNode = inSrc ? nodes.find((n) => n.id === inSrc.from) : null;
            const varSrcNode = varSrc ? nodes.find((n) => n.id === varSrc.from) : null;
            const localScope = { ...scopeVars };

            // Sliders are variable providers: wiring one into the block binds
            // its variable (e.g. k = 9) instead of replacing the expression or
            // overwriting the CAS variable with the slider's current value.
            for (const srcNode of [inSrcNode, varSrcNode]) {
              if (srcNode?.type === 'slider' && isValidSymbol(srcNode.data.variable)) {
                localScope[srcNode.data.variable.trim()] = String(srcNode.data.value);
              }
            }
            if (varSrcNode?.type !== 'slider' && wiredVar?.ast && isValidSymbol(node.data.variable || 'x')) {
              localScope[node.data.variable || 'x'] = astToInputString(wiredVar.ast);
            }

            const baseSource = inSrcNode?.type === 'slider'
              ? (node.data.expr || '0')
              : (wiredIn?.ast || node.data.expr || '0');
            const simplified = substituteAndSimplify(lib, baseSource, localScope, !!node.data.complex);
            const piped = !!inSrcNode && inSrcNode.type !== 'slider' && !!wiredIn?.ast;
            const pipedText = piped ? (wiredIn.text || astToInputString(wiredIn.ast)) : null;
            const mode = node.data.mode || 'simplify';
            if (mode === 'diff') {
              const d = differentiateExpr(lib, simplified, node.data.variable || 'x', node.data.order || 1, !!node.data.complex);
              results[id] = { ...d, numeric: evalNumeric(d.ast, {}), scope: localScope, piped, pipedText };
            } else if (mode === 'taylor') {
              const t = taylorExpandExpr(lib, simplified, node.data.variable || 'x', node.data.center || '0', node.data.order || 3, !!node.data.complex);
              results[id] = { ...t, numeric: evalNumeric(t.ast, {}), scope: localScope, piped, pipedText };
            } else {
              results[id] = {
                ast: simplified,
                latex: astToLatex(simplified),
                text: lib.printNode(simplified),
                numeric: evalNumeric(simplified, {}),
                complex: evalComplex(simplified, {}),
                steps: [{ title: 'Canonical simplification', latex: astToLatex(simplified) }],
                scope: localScope,
                piped,
                pipedText,
              };
            }
          } else if (node.type === 'diff') {
            const wiredIn = getIn('in');
            if (!wiredIn?.ast) {
              results[id] = { empty: true, scope: scopeVars };
            } else {
              const v = isValidSymbol(node.data.variable) ? node.data.variable : 'x';
              const d = differentiateExpr(lib, wiredIn.ast, v, node.data.order || 1, false);
              results[id] = { ...d, label: `d/d${v}`, scope: scopeVars };
            }
          } else if (node.type === 'taylor') {
            const wiredIn = getIn('in');
            const wiredCenter = getIn('center');
            const centerEdge = inEdges.find((e) => e.toPort === 'center');
            const centerSrcNode = centerEdge ? nodes.find((n) => n.id === centerEdge.from) : null;
            const centerPiped = !!centerSrcNode && !!wiredCenter?.ast;
            const centerPipedText = centerPiped
              ? (centerSrcNode.type === 'slider' ? String(centerSrcNode.data.value) : (wiredCenter.text || astToInputString(wiredCenter.ast)))
              : null;
            if (!wiredIn?.ast) {
              results[id] = { empty: true, scope: scopeVars, centerPiped, centerPipedText };
            } else {
              const v = isValidSymbol(node.data.variable) ? node.data.variable : 'x';
              const cStr = wiredCenter?.ast ? astToInputString(wiredCenter.ast) : (node.data.center || '0');
              const t = taylorExpandExpr(lib, wiredIn.ast, v, cStr, node.data.order || 3, false);
              results[id] = { ...t, label: `T_${node.data.order || 3}(${v})`, scope: scopeVars, centerPiped, centerPipedText };
            }
          } else if (node.type === 'subst') {
            const wiredIn = getIn('in');
            const wiredVal = getIn('val');
            const valEdge = inEdges.find((e) => e.toPort === 'val');
            const valSrcNode = valEdge ? nodes.find((n) => n.id === valEdge.from) : null;
            const sliderVar = valSrcNode?.type === 'slider' && isValidSymbol(valSrcNode.data.variable)
              ? valSrcNode.data.variable.trim()
              : null;
            const valPiped = !!valSrcNode && !!wiredVal?.ast;
            const valPipedText = valPiped
              ? (valSrcNode.type === 'slider' ? String(valSrcNode.data.value) : (wiredVal.text || astToInputString(wiredVal.ast)))
              : null;
            if (!wiredIn?.ast) {
              results[id] = { empty: true, scope: scopeVars, valPiped, valPipedText, pipedVariable: sliderVar };
            } else {
              const v = sliderVar || (isValidSymbol(node.data.variable) ? node.data.variable : 'x');
              const rep = sliderVar
                ? String(valSrcNode.data.value)
                : wiredVal?.ast
                  ? astToInputString(wiredVal.ast)
                  : (node.data.value || '0');
              const ast = substituteAndSimplify(lib, wiredIn.ast, { ...scopeVars, [v]: rep }, false);
              results[id] = {
                ast,
                latex: astToLatex(ast),
                text: lib.printNode(ast),
                numeric: evalNumeric(ast, {}),
                steps: [{ title: `Substitute ${v} = ${rep}`, latex: astToLatex(ast) }],
                scope: scopeVars,
                valPiped,
                valPipedText,
                pipedVariable: sliderVar,
              };
            }
          } else if (node.type === 'reim') {
            const wiredIn = getIn('in');
            if (!wiredIn?.ast) {
              results[id] = { empty: true, scope: scopeVars };
            } else {
              const s = astToInputString(wiredIn.ast);
              const optsC = makeOpts(lib, true);
              const reAst = lib.simplify(`re(${s})`, optsC);
              const imAst = lib.simplify(`im(${s})`, optsC);
              const absAst = lib.simplify(`abs(${s})`, optsC);
              const conjAst = lib.simplify(`conj(${s})`, optsC);
              results[id] = {
                ast: wiredIn.ast,
                latex: astToLatex(wiredIn.ast),
                ports: {
                  re: { ast: reAst, latex: astToLatex(reAst), text: lib.printNode(reAst) },
                  im: { ast: imAst, latex: astToLatex(imAst), text: lib.printNode(imAst) },
                  abs: { ast: absAst, latex: astToLatex(absAst), text: lib.printNode(absAst) },
                  conj: { ast: conjAst, latex: astToLatex(conjAst), text: lib.printNode(conjAst) },
                },
                scope: scopeVars,
              };
            }
          } else if (node.type === 'solve') {
            const inEdge = inEdges.find((e) => e.toPort === 'in');
            const wiredIn = getIn('in');
            const wiredSrc = inEdge ? nodes.find((n) => n.id === inEdge.from) : null;
            const v = isValidSymbol(node.data.variable) ? node.data.variable : 'x';
            const complex = !!node.data.complex;

            // A slider wired into `eq` means "bind this slider's variable",
            // not "replace the equation with the slider's current value".
            const localScope = { ...scopeVars };
            if (wiredSrc?.type === 'slider' && isValidSymbol(wiredSrc.data.variable)) {
              localScope[wiredSrc.data.variable.trim()] = String(wiredSrc.data.value);
            }

            const typedEq = node.data.expr || 'x^2 - 4 = 0';
            const eqInput = wiredSrc?.type === 'slider'
              ? typedEq
              : wiredIn?.ast
                ? astToInputString(wiredIn.ast)
                : typedEq;

            // Substitute slider values into both sides, keeping the `=`, so
            // `x^2 = k` is solved instead of left symbolic.
            const eqResolved = Object.keys(localScope).length === 0
              ? eqInput
              : eqInput
                .split('=')
                .map((side) => astToInputString(substituteAndSimplify(lib, side.trim() || '0', localScope, complex)))
                .join(' = ');

            const solved = solveEquation(lib, eqResolved, v, complex);
            const piped = !!wiredSrc && wiredSrc.type !== 'slider' && !!wiredIn?.ast;
            results[id] = {
              ast: solved.roots[0]?.ast || null,
              latex: solved.canonicalLatex,
              roots: solved.roots,
              steps: solved.steps,
              scope: localScope,
              piped,
              pipedText: piped ? (wiredIn.text || astToInputString(wiredIn.ast)) : null,
            };
          } else if (node.type === 'plot') {
            const exprInputs = getAllIn('exprs').filter((x) => x.ast);
            const rootInputs = getAllIn('roots').flatMap((x) => x.roots || []);
            results[id] = { exprInputs, rootInputs, scope: scopeVars };
          } else if (node.type === 'inspector') {
            const wiredIn = getIn('in');
            results[id] = { target: wiredIn || null, scope: scopeVars };
          }
        } catch (err) {
          results[id] = { error: err?.message || 'Evaluation error', scope: scopeVars };
        }
      }
    }

    return { results, globalScope };
  }, [nodes, edges, libState.lib, settings]);

  // ============================================================================
  // 11. CANVAS INTERACTIONS (PAN, ZOOM, NODE DRAG, WIRING, FRAMES)
  // ============================================================================

  const screenToWorld = useCallback((sx, sy) => {
    const rect = canvasWrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (sx - rect.left - vp.x) / vp.zoom,
      y: (sy - rect.top - vp.y) / vp.zoom,
    };
  }, [vp]);

  const snap = useCallback((val) => (snapToGrid ? Math.round(val / GRID_SIZE) * GRID_SIZE : val), [snapToGrid]);

  const getPortPosition = useCallback((node, portId, isOutput) => {
    const meta = NODE_META[node.type];
    const list = isOutput ? meta.outputs : meta.inputs;
    const idx = Math.max(0, list.findIndex((p) => p.id === portId));
    const count = list.length || 1;
    const spacing = Math.min(34, ((node.h || 180) - 56) / Math.max(1, count));
    const yOffset = 52 + idx * spacing;
    return {
      x: isOutput ? node.x + (node.w || 280) : node.x,
      y: node.y + yOffset,
    };
  }, []);

  const handleCanvasPointerDown = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    setQuickAdd(null);
    setSelectedId(null);
    panRef.current = { x: e.clientX, y: e.clientY, vx: vp.x, vy: vp.y };
  };

  const handleCanvasPointerMove = (e) => {
    if (panRef.current) {
      const { x, y, vx, vy } = panRef.current;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      setVp((v) => ({ ...v, x: vx + dx, y: vy + dy }));
      return;
    }
    if (dragNodeRef.current) {
      const { id, startX, startY, origX, origY } = dragNodeRef.current;
      const dx = (e.clientX - startX) / vp.zoom;
      const dy = (e.clientY - startY) / vp.zoom;
      setNodes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, x: snap(origX + dx), y: snap(origY + dy) } : n))
      );
      return;
    }
    if (dragFrameRef.current) {
      const { id, startX, startY, origX, origY, childOrigins } = dragFrameRef.current;
      const dx = snap((e.clientX - startX) / vp.zoom);
      const dy = snap((e.clientY - startY) / vp.zoom);
      setFrames((prev) =>
        prev.map((f) => (f.id === id ? { ...f, x: origX + dx, y: origY + dy } : f))
      );
      if (childOrigins.length > 0) {
        setNodes((prev) =>
          prev.map((n) => {
            const c = childOrigins.find((ch) => ch.id === n.id);
            return c ? { ...n, x: c.x + dx, y: c.y + dy } : n;
          })
        );
      }
      return;
    }
    if (resizeRef.current) {
      const { kind, id, startX, startY, origW, origH } = resizeRef.current;
      const dw = (e.clientX - startX) / vp.zoom;
      const dh = (e.clientY - startY) / vp.zoom;
      if (kind === 'node') {
        setNodes((prev) =>
          prev.map((n) => (n.id === id ? { ...n, w: Math.max(240, snap(origW + dw)), h: Math.max(150, snap(origH + dh)) } : n))
        );
      } else {
        setFrames((prev) =>
          prev.map((f) => (f.id === id ? { ...f, w: Math.max(220, snap(origW + dw)), h: Math.max(160, snap(origH + dh)) } : f))
        );
      }
      return;
    }
    if (wiring) {
      const pt = screenToWorld(e.clientX, e.clientY);
      setWiring((w) => (w ? { ...w, mx: pt.x, my: pt.y } : null));
    }
  };

  const handleCanvasPointerUp = () => {
    panRef.current = null;
    dragNodeRef.current = null;
    dragFrameRef.current = null;
    resizeRef.current = null;
    if (wiring) setWiring(null);
  };

  useEffect(() => {
    const releaseAll = () => {
      panRef.current = null;
      dragNodeRef.current = null;
      dragFrameRef.current = null;
      resizeRef.current = null;
    };
    window.addEventListener('pointerup', releaseAll);
    window.addEventListener('pointercancel', releaseAll);
    return () => {
      window.removeEventListener('pointerup', releaseAll);
      window.removeEventListener('pointercancel', releaseAll);
    };
  }, []);

  const handleCanvasWheel = (e) => {
    e.preventDefault();
    const rect = canvasWrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextZoom = Math.max(0.2, Math.min(2.5, vp.zoom * factor));
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const wx = (mx - vp.x) / vp.zoom;
    const wy = (my - vp.y) / vp.zoom;
    setVp({
      zoom: nextZoom,
      x: mx - wx * nextZoom,
      y: my - wy * nextZoom,
    });
  };

  const handlePortPointerDown = (e, nodeId, port, isOutput) => {
    e.stopPropagation();
    if (!isOutput) return;
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const pos = getPortPosition(node, port.id, true);
    setWiring({ fromId: nodeId, fromPort: port.id, fromType: port.type, mx: pos.x, my: pos.y });
  };

  const handlePortPointerUp = (e, nodeId, port, isOutput) => {
    e.stopPropagation();
    if (!wiring || isOutput) return;
    if (!isPortCompatible(wiring.fromType, port.type, port.accepts)) {
      const want = port.accepts ? port.accepts.join(' / ') : port.type;
      setToast({ type: 'error', text: `This input needs ${want}, but the wire carries ${wiring.fromType}` });
      setWiring(null);
      return;
    }
    if (!settings.allowCycles && wouldCreateCycle(nodes, edges, wiring.fromId, nodeId)) {
      setToast({ type: 'error', text: 'Cycle detected! Enable Feedback Loops in Settings to allow.' });
      setWiring(null);
      return;
    }
    setEdges((prev) => {
      const exists = prev.some(
        (ed) => ed.from === wiring.fromId && ed.fromPort === wiring.fromPort && ed.to === nodeId && ed.toPort === port.id
      );
      if (exists) return prev;
      const filtered = port.multi ? prev : prev.filter((ed) => !(ed.to === nodeId && ed.toPort === port.id));
      return [...filtered, { id: uid('e'), from: wiring.fromId, fromPort: wiring.fromPort, to: nodeId, toPort: port.id }];
    });
    setWiring(null);
  };

  const addNode = (type, wx, wy) => {
    const meta = NODE_META[type];
    const center = wx !== undefined ? { x: wx, y: wy } : screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
    const defaults = {
      slider: { variable: 'k', value: 2, min: -10, max: 10, step: 0.5, playing: false },
      expr: { expr: 'x^2 + 1', complex: false },
      cas: { expr: 'sin(x) + x^2', complex: false, mode: 'simplify', variable: 'x', order: 1, center: '0' },
      diff: { variable: 'x', order: 1 },
      taylor: { variable: 'x', center: '0', order: 3 },
      subst: { variable: 'x', value: '2' },
      reim: {},
      solve: { expr: 'x^2 - 4*x + 2 = 0', variable: 'x', complex: false },
      plot: { mode: 'cartesian', showTangent: false, tangentX: 0 },
      inspector: { tab: 'ast' },
      note: { editing: true, content: '### Note\nWrite Markdown & KaTeX like $\\int_0^\\pi \\sin(x)\\,dx = 2$.' },
    };
    const newNode = {
      id: uid(type),
      type,
      x: snap(center.x - meta.defaultSize.w / 2),
      y: snap(center.y - meta.defaultSize.h / 2),
      w: meta.defaultSize.w,
      h: meta.defaultSize.h,
      data: defaults[type] || {},
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedId(newNode.id);
    setQuickAdd(null);
  };

  const addFrame = () => {
    const center = screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
    setFrames((prev) => [
      ...prev,
      { id: uid('fr'), title: 'Group Section', x: snap(center.x - 200), y: snap(center.y - 140), w: 400, h: 280, color: 'indigo' },
    ]);
  };

  const deleteNode = (id) => {
    setNodes((prev) => prev.filter((n) => n.id !== id));
    setEdges((prev) => prev.filter((e) => e.from !== id && e.to !== id));
    setAnnotations((prev) => prev.filter((a) => a.from !== id && a.to !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const updateNodeData = (id, patch) => {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));
  };

  const pinInspectorForNode = (sourceId) => {
    const src = nodes.find((n) => n.id === sourceId);
    if (!src) return;
    const outPort = NODE_META[src.type]?.outputs[0]?.id;
    const inspId = uid('inspector');
    const newNode = {
      id: inspId,
      type: 'inspector',
      x: snap(src.x + (src.w || 300) + 50),
      y: snap(src.y),
      w: 350,
      h: 280,
      data: { tab: dockTab },
    };
    setNodes((prev) => [...prev, newNode]);
    if (outPort) {
      setEdges((prev) => [...prev, { id: uid('e'), from: sourceId, fromPort: outPort, to: inspId, toPort: 'in' }]);
    }
    setSelectedId(inspId);
  };

  const fitView = () => {
    if (nodes.length === 0) {
      setVp({ x: 40, y: 40, zoom: 1 });
      return;
    }
    const rect = canvasWrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    nodes.forEach((n) => {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + (n.w || 280));
      maxY = Math.max(maxY, n.y + (n.h || 200));
    });
    const pad = 80;
    const bw = Math.max(200, maxX - minX + pad * 2);
    const bh = Math.max(200, maxY - minY + pad * 2);
    const zoom = Math.max(0.25, Math.min(1.2, Math.min(rect.width / bw, rect.height / bh)));
    setVp({
      zoom,
      x: rect.width / 2 - ((minX + maxX) / 2) * zoom,
      y: rect.height / 2 - ((minY + maxY) / 2) * zoom,
    });
  };

  // ============================================================================
  // 12. WORKSPACE EXPORT & IMPORT (NATIVE + NANOLAB COMPATIBLE)
  // ============================================================================

  const handleExportJson = () => {
    const payload = { version: 1, app: 'NanoFlow', nodes, edges, frames, annotations };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nanoflow-workspace.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
          setNodes(parsed.nodes);
          setEdges(parsed.edges);
          setFrames(parsed.frames || []);
          setAnnotations(parsed.annotations || []);
          setToast({ type: 'success', text: 'Imported NanoFlow workspace!' });
        } else if (Array.isArray(parsed.cells)) {
          // Convert NanoLab linear cells into positioned NanoFlow blocks
          const convertedNodes = [];
          const convertedEdges = [];
          let x = 80;
          let y = 100;
          let prevCasId = null;
          parsed.cells.forEach((cell, idx) => {
            const t = (cell.type || '').toLowerCase();
            const id = uid(t || 'cell');
            if (t === 'note') {
              convertedNodes.push({ id, type: 'note', x, y, w: 320, h: 180, data: { editing: false, content: cell.content || cell.text || '' } });
            } else if (t === 'slider') {
              convertedNodes.push({ id, type: 'slider', x, y, w: 260, h: 155, data: { variable: cell.name || cell.variable || 'a', value: Number(cell.value ?? 1), min: Number(cell.min ?? -5), max: Number(cell.max ?? 5), step: Number(cell.step ?? 0.5), playing: false } });
            } else if (t === 'solve') {
              convertedNodes.push({ id, type: 'solve', x, y, w: 320, h: 220, data: { expr: cell.expr || cell.expression || '', variable: cell.variable || 'x', complex: !!cell.complex } });
              if (prevCasId && !cell.expr) convertedEdges.push({ id: uid('e'), from: prevCasId, fromPort: 'out', to: id, toPort: 'in' });
            } else if (t === 'plot') {
              convertedNodes.push({ id, type: 'plot', x, y, w: 450, h: 360, data: { mode: cell.mode === 'argand' ? 'argand' : 'cartesian', showTangent: false, tangentX: 0 } });
              if (prevCasId) convertedEdges.push({ id: uid('e'), from: prevCasId, fromPort: 'out', to: id, toPort: 'exprs' });
            } else {
              convertedNodes.push({ id, type: 'cas', x, y, w: 320, h: 210, data: { expr: cell.expr || cell.expression || 'x^2', complex: !!cell.complex, mode: 'simplify', variable: 'x', order: 1, center: '0' } });
              prevCasId = id;
            }
            x += 360;
            if ((idx + 1) % 3 === 0) { x = 80; y += 300; }
          });
          setNodes(convertedNodes);
          setEdges(convertedEdges);
          setFrames([]);
          setAnnotations([]);
          setToast({ type: 'success', text: `Converted ${convertedNodes.length} NanoLab cells!` });
        } else {
          setToast({ type: 'error', text: 'Unrecognized JSON format.' });
        }
      } catch {
        setToast({ type: 'error', text: 'Invalid JSON file.' });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // ============================================================================
  // 13. NODE BODY RENDERER
  // ============================================================================

  const renderNodeBody = (node) => {
    const res = evalResults.results[node.id] || {};
    const inputCls = `min-w-0 px-2 py-1 rounded text-xs font-mono outline-none border transition-colors ${
      dark
        ? 'bg-[#0b0e14] border-slate-700/80 text-slate-100 focus:border-indigo-500'
        : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-indigo-500'
    }`;

    if (node.type === 'slider') {
      const validVar = isValidSymbol(node.data.variable);
      return (
        <div className="space-y-2.5" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2">
            <input
              value={node.data.variable}
              onChange={(e) => updateNodeData(node.id, { variable: e.target.value })}
              className={`${inputCls} w-14 shrink-0 text-center font-bold ${!validVar ? 'border-rose-500 text-rose-400' : ''}`}
              title="Lowercase letters [a-z]+ only"
            />
            <span className="text-xs opacity-60">=</span>
            <input
              type="number"
              value={node.data.value}
              step={node.data.step}
              onChange={(e) => updateNodeData(node.id, { value: Number(e.target.value) })}
              className={`${inputCls} flex-1`}
            />
            <button
              onClick={() => updateNodeData(node.id, { playing: !node.data.playing })}
              className={`p-1.5 rounded border ${node.data.playing ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400' : 'border-slate-500/30 hover:bg-slate-500/10'}`}
              title="Animate slider"
            >
              {node.data.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
          </div>
          {!validVar && (
            <div className="text-[10px] text-rose-400">Symbols must be lowercase [a-z]+ only</div>
          )}
          <input
            type="range"
            min={node.data.min}
            max={node.data.max}
            step={node.data.step}
            value={node.data.value}
            onChange={(e) => updateNodeData(node.id, { value: Number(e.target.value) })}
            className="w-full accent-emerald-500 cursor-pointer"
          />
          <div className="grid grid-cols-3 gap-1.5 text-[10px]">
            <label className="opacity-70">min<input type="number" value={node.data.min} onChange={(e) => updateNodeData(node.id, { min: Number(e.target.value) })} className={`${inputCls} mt-0.5 w-full text-[10px]`} /></label>
            <label className="opacity-70">max<input type="number" value={node.data.max} onChange={(e) => updateNodeData(node.id, { max: Number(e.target.value) })} className={`${inputCls} mt-0.5 w-full text-[10px]`} /></label>
            <label className="opacity-70">step<input type="number" value={node.data.step} onChange={(e) => updateNodeData(node.id, { step: Math.max(0.01, Number(e.target.value)) })} className={`${inputCls} mt-0.5 w-full text-[10px]`} /></label>
          </div>
        </div>
      );
    }

    if (node.type === 'expr') {
      return (
        <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1.5">
            <input
              value={node.data.expr}
              onChange={(e) => updateNodeData(node.id, { expr: e.target.value })}
              placeholder="e.g. sin(x) + cos(2*x)/2"
              className={`${inputCls} flex-1`}
            />
            <button
              onClick={() => updateNodeData(node.id, { complex: !node.data.complex })}
              className={`px-2 py-1 rounded text-[11px] font-bold border ${node.data.complex ? 'bg-purple-500/20 border-purple-500 text-purple-300' : 'border-slate-500/30 opacity-75'}`}
              title="Toggle Real / Complex domain"
            >
              {node.data.complex ? 'ℂ' : 'ℝ'}
            </button>
          </div>
          <div className={`p-2 rounded-lg min-h-[44px] flex items-center justify-center overflow-x-auto ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
            {res.error ? (
              <span className="text-[11px] text-rose-400">{res.error}</span>
            ) : (
              <KatexMath tex={res.latex} />
            )}
          </div>
        </div>
      );
    }

    if (node.type === 'cas') {
      return (
        <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1.5">
            <select
              value={node.data.mode || 'simplify'}
              onChange={(e) => updateNodeData(node.id, { mode: e.target.value })}
              className={`${inputCls} w-28`}
            >
              <option value="simplify">Simplify</option>
              <option value="diff">Diff</option>
              <option value="taylor">Taylor</option>
            </select>
            <button
              onClick={() => updateNodeData(node.id, { complex: !node.data.complex })}
              className={`px-2 py-1 rounded text-[11px] font-bold border ${node.data.complex ? 'bg-purple-500/20 border-purple-500 text-purple-300' : 'border-slate-500/30 opacity-75'}`}
            >
              {node.data.complex ? 'ℂ' : 'ℝ'}
            </button>
            {(node.data.mode === 'diff' || node.data.mode === 'taylor') && (
              <input
                type="number"
                min={1}
                max={6}
                value={node.data.order || 1}
                onChange={(e) => updateNodeData(node.id, { order: Number(e.target.value) })}
                className={`${inputCls} w-12 text-center`}
                title="Order"
              />
            )}
          </div>
          {res.piped ? (
            <input
              disabled
              value={res.pipedText || ''}
              className={`${inputCls} w-full cursor-not-allowed`}
              title="Piped from the connected expression. Disconnect the wire to edit."
            />
          ) : (
            <input
              value={node.data.expr}
              onChange={(e) => updateNodeData(node.id, { expr: e.target.value })}
              placeholder="Expression, or wire into 'in'"
              className={`${inputCls} w-full`}
            />
          )}
          <div className={`p-2.5 rounded-lg min-h-[52px] flex flex-col items-center justify-center overflow-x-auto ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
            {res.error ? (
              <span className="text-[11px] text-rose-400">{res.error}</span>
            ) : (
              <>
                <KatexMath tex={res.latex} />
                {Number.isFinite(res.numeric) && (
                  <span className="text-[10px] font-mono opacity-55 mt-1">≈ {Number(res.numeric.toFixed(6))}</span>
                )}
              </>
            )}
          </div>
        </div>
      );
    }

    if (node.type === 'diff') {
      const validVar = isValidSymbol(node.data.variable);
      return (
        <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2 text-xs">
            <span className="opacity-70">d/d</span>
            <input
              value={node.data.variable}
              onChange={(e) => updateNodeData(node.id, { variable: e.target.value })}
              className={`${inputCls} w-12 text-center ${!validVar ? 'border-rose-500' : ''}`}
            />
            <span className="opacity-70">order</span>
            <input
              type="number"
              min={1}
              max={5}
              value={node.data.order}
              onChange={(e) => updateNodeData(node.id, { order: Math.max(1, Math.min(5, Number(e.target.value))) })}
              className={`${inputCls} w-14 text-center`}
            />
          </div>
          <div className={`p-2.5 rounded-lg min-h-[54px] flex items-center justify-center overflow-x-auto ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
            {res.empty ? (
              <span className="text-[11px] opacity-45">Wire an expression into f(x)</span>
            ) : res.error ? (
              <span className="text-[11px] text-rose-400">{res.error}</span>
            ) : (
              <KatexMath tex={res.latex} />
            )}
          </div>
        </div>
      );
    }

    if (node.type === 'taylor') {
      return (
        <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="grid grid-cols-3 gap-1.5 text-[10px]">
            <label className="opacity-70">var<input value={node.data.variable} onChange={(e) => updateNodeData(node.id, { variable: e.target.value })} className={`${inputCls} mt-0.5 w-full`} /></label>
            <label className="opacity-70">center{res.centerPiped ? (
              <input
                disabled
                value={res.centerPipedText || ''}
                className={`${inputCls} mt-0.5 w-full cursor-not-allowed`}
                title="Center is piped from the connected node. Disconnect the wire to edit."
              />
            ) : (
              <input value={node.data.center} onChange={(e) => updateNodeData(node.id, { center: e.target.value })} className={`${inputCls} mt-0.5 w-full`} />
            )}</label>
            <label className="opacity-70">order<input type="number" min={1} max={6} value={node.data.order} onChange={(e) => updateNodeData(node.id, { order: Number(e.target.value) })} className={`${inputCls} mt-0.5 w-full`} /></label>
          </div>
          <div className={`p-2.5 rounded-lg min-h-[58px] flex items-center justify-center overflow-x-auto ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
            {res.empty ? (
              <span className="text-[11px] opacity-45">Wire an expression into f(x)</span>
            ) : res.error ? (
              <span className="text-[11px] text-rose-400">{res.error}</span>
            ) : (
              <KatexMath tex={res.latex} />
            )}
          </div>
        </div>
      );
    }

    if (node.type === 'subst') {
      return (
        <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2 text-xs">
            {res.pipedVariable ? (
              <input
                disabled
                value={res.pipedVariable}
                className={`${inputCls} w-14 shrink-0 text-center cursor-not-allowed`}
                title="Variable is set by the wired slider. Disconnect the wire to edit."
              />
            ) : (
              <input value={node.data.variable} onChange={(e) => updateNodeData(node.id, { variable: e.target.value })} className={`${inputCls} w-14 shrink-0 text-center`} />
            )}
            <span className="opacity-60">←</span>
            {res.valPiped ? (
              <input
                disabled
                value={res.valPipedText || ''}
                className={`${inputCls} flex-1 cursor-not-allowed`}
                title="Value is piped from the connected node. Disconnect the wire to edit."
              />
            ) : (
              <input value={node.data.value} onChange={(e) => updateNodeData(node.id, { value: e.target.value })} placeholder="value or wire" className={`${inputCls} flex-1`} />
            )}
          </div>
          <div className={`p-2.5 rounded-lg min-h-[52px] flex items-center justify-center overflow-x-auto ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
            {res.empty ? <span className="text-[11px] opacity-45">Wire expr → in</span> : <KatexMath tex={res.latex} />}
          </div>
        </div>
      );
    }

    if (node.type === 'reim') {
      const p = res.ports;
      return (
        <div className="space-y-1.5 text-xs" onPointerDown={(e) => e.stopPropagation()}>
          {res.empty ? (
            <div className={`p-3 rounded-lg text-center opacity-45 ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>Wire complex expr into z</div>
          ) : p ? (
            ['re', 'im', 'abs', 'conj'].map((k) => (
              <div key={k} className={`flex items-center justify-between px-2 py-1 rounded ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
                <span className="text-[10px] font-mono uppercase opacity-60 shrink-0">{k}</span>
                <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden text-right pr-1"><KatexMath tex={p[k]?.latex} /></div>
              </div>
            ))
          ) : (
            <div className="text-rose-400 text-[11px]">{res.error}</div>
          )}
        </div>
      );
    }

    if (node.type === 'solve') {
      return (
        <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1.5">
            {res.piped ? (
              <input
                disabled
                value={res.pipedText && res.pipedText.includes('=') ? res.pipedText : `${res.pipedText || 'piped expression'} = 0`}
                className={`${inputCls} flex-1 cursor-not-allowed`}
                title="Piped from the connected expression. Disconnect the wire to edit."
              />
            ) : (
              <input
                value={node.data.expr}
                onChange={(e) => updateNodeData(node.id, { expr: e.target.value })}
                placeholder="Type lhs = rhs, or wire an expression"
                className={`${inputCls} flex-1`}
              />
            )}
            <input
              value={node.data.variable}
              onChange={(e) => updateNodeData(node.id, { variable: e.target.value })}
              className={`${inputCls} w-14 shrink-0 text-center`}
              title="Solve for variable"
            />
            <button
              onClick={() => updateNodeData(node.id, { complex: !node.data.complex })}
              className={`px-2 py-1 shrink-0 rounded text-[11px] font-bold border ${node.data.complex ? 'bg-purple-500/20 border-purple-500 text-purple-300' : 'border-slate-500/30 opacity-75'}`}
            >
              {node.data.complex ? 'ℂ' : 'ℝ'}
            </button>
          </div>
          <div className={`p-2 rounded-lg space-y-1.5 max-h-[120px] overflow-y-auto ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
            {res.error ? (
              <span className="text-[11px] text-rose-400">{res.error}</span>
            ) : res.roots && res.roots.length > 0 ? (
              res.roots.map((r, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
                    <KatexMath tex={`${node.data.variable}_${i + 1} = ${r.latex}`} />
                  </div>
                  <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono shrink-0 ${r.exact ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
                    {r.exact ? 'EXACT' : 'NUM'}
                  </span>
                </div>
              ))
            ) : (
              <span className="text-[11px] opacity-50">No roots found in {node.data.complex ? 'ℂ' : 'ℝ'}</span>
            )}
          </div>
        </div>
      );
    }

    if (node.type === 'plot') {
      return (
        <div className="flex flex-col h-[calc(100%-4px)] gap-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex rounded-md overflow-hidden border border-slate-500/30">
              <button
                onClick={() => updateNodeData(node.id, { mode: 'cartesian' })}
                className={`px-2 py-0.5 ${node.data.mode !== 'argand' ? 'bg-cyan-500/20 text-cyan-400 font-semibold' : 'opacity-60'}`}
              >
                ℝ² 2D
              </button>
              <button
                onClick={() => updateNodeData(node.id, { mode: 'argand' })}
                className={`px-2 py-0.5 ${node.data.mode === 'argand' ? 'bg-purple-500/20 text-purple-400 font-semibold' : 'opacity-60'}`}
              >
                ℂ Argand
              </button>
            </div>
            {node.data.mode !== 'argand' && (
              <label className="flex items-center gap-1.5 cursor-pointer opacity-80">
                <input
                  type="checkbox"
                  checked={!!node.data.showTangent}
                  onChange={(e) => updateNodeData(node.id, { showTangent: e.target.checked })}
                  className="accent-rose-500"
                />
                <span>Tangent</span>
                {node.data.showTangent && (
                  <input
                    type="number"
                    step={0.25}
                    value={node.data.tangentX ?? 0}
                    onChange={(e) => updateNodeData(node.id, { tangentX: Number(e.target.value) })}
                    className={`${inputCls} w-14 py-0 text-[10px]`}
                  />
                )}
              </label>
            )}
          </div>
          <div className="flex-1 min-h-0">
            <InteractivePlotCanvas
              exprItems={res.exprInputs || []}
              rootItems={res.rootInputs || []}
              mode={node.data.mode || 'cartesian'}
              showTangent={!!node.data.showTangent}
              tangentX={node.data.tangentX ?? 0}
              dark={dark}
            />
          </div>
        </div>
      );
    }

    if (node.type === 'inspector') {
      const target = res.target;
      const tab = node.data.tab || 'ast';
      return (
        <div className="flex flex-col h-full gap-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex gap-1 border-b border-slate-500/20 pb-1.5 text-[11px]">
            {['ast', 'steps', 'scope'].map((t) => (
              <button
                key={t}
                onClick={() => updateNodeData(node.id, { tab: t })}
                className={`px-2 py-0.5 rounded capitalize ${tab === t ? 'bg-violet-500/20 text-violet-400 font-semibold' : 'opacity-60 hover:opacity-100'}`}
              >
                {t === 'ast' ? 'AST Tree' : t === 'steps' ? 'Derivation' : 'Scope'}
              </button>
            ))}
          </div>
          <div className={`flex-1 overflow-y-auto p-2 rounded-lg max-h-[185px] ${dark ? 'bg-[#0b0e14]' : 'bg-slate-50'}`}>
            {!target ? (
              <div className="text-[11px] opacity-45 text-center py-6">Wire any block into this Inspector</div>
            ) : tab === 'ast' ? (
              target.ast ? <AstTreeNode node={target.ast} dark={dark} /> : <span className="text-xs opacity-50">No AST available</span>
            ) : tab === 'steps' ? (
              target.steps?.length ? (
                <div className="space-y-2">
                  {target.steps.map((s, i) => (
                    <div key={i} className={`p-1.5 rounded border ${dark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200 bg-white'}`}>
                      <div className="text-[10px] opacity-60 mb-1">{i + 1}. {s.title}</div>
                      <div className="overflow-x-auto overflow-y-hidden"><KatexMath tex={s.latex} /></div>
                    </div>
                  ))}
                </div>
              ) : <span className="text-xs opacity-50">No derivation steps</span>
            ) : (
              <div className="space-y-1 font-mono text-[11px]">
                {Object.entries(evalResults.globalScope).map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <span className="text-emerald-400">{k}</span>
                    <span>{v}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (node.type === 'note') {
      return (
        <div className="flex flex-col h-full gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex justify-end">
            <button
              onClick={() => updateNodeData(node.id, { editing: !node.data.editing })}
              className="text-[10px] px-2 py-0.5 rounded border border-slate-500/30 hover:bg-slate-500/10"
            >
              {node.data.editing ? 'Preview' : 'Edit'}
            </button>
          </div>
          {node.data.editing ? (
            <textarea
              value={node.data.content}
              onChange={(e) => updateNodeData(node.id, { content: e.target.value })}
              className={`${inputCls} w-full flex-1 min-h-[100px] resize-none`}
            />
          ) : (
            <div className="flex-1 overflow-y-auto pr-1">
              <RichNoteRenderer content={node.data.content} dark={dark} />
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  // ============================================================================
  // 14. MAIN LAYOUT RENDER
  // ============================================================================

  const selectedNode = nodes.find((n) => n.id === selectedId);
  const selectedRes = selectedId ? evalResults.results[selectedId] : null;

  const themeBg = dark ? 'bg-[#0b0e14] text-slate-100' : 'bg-[#f3f6fb] text-slate-900';
  const panelBg = dark ? 'bg-[#111622] border-slate-800' : 'bg-white border-slate-200';
  const cardBg = dark ? 'bg-[#131824] border-[#242c40]' : 'bg-white border-[#d8e0ed]';

  return (
    <div className={`w-screen h-screen flex flex-col overflow-hidden select-none ${themeBg}`}>
      {/* TOP HEADER BAR */}
      <header className={`h-12 px-3 flex items-center justify-between border-b z-30 shrink-0 ${panelBg}`}>
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-bold text-sm shadow">
            ∂λ
          </div>
          <span className="font-bold tracking-tight text-sm">NanoFlow</span>

          {/* Commit Switcher Badge */}
          <div className="relative">
            <button
              onClick={() => setCommitOpen((o) => !o)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors ${
                dark ? 'bg-slate-900 border-slate-700 hover:border-indigo-500' : 'bg-slate-100 border-slate-300 hover:border-indigo-500'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${
                libState.status === 'ready' ? 'bg-emerald-400' :
                libState.status === 'loading' ? 'bg-amber-400 animate-pulse' : 'bg-rose-500'
              }`} />
              <span>@{commit}</span>
            </button>
            {commitOpen && (
              <div className={`absolute left-0 mt-2 w-64 p-3 rounded-xl border shadow-2xl z-50 ${panelBg}`}>
                <div className="text-xs font-semibold mb-1.5">nanoalgebra Commit</div>
                <div className="flex gap-1.5 mb-2">
                  <input
                    value={commitInput}
                    onChange={(e) => setCommitInput(e.target.value)}
                    maxLength={7}
                    className={`flex-1 px-2 py-1 rounded text-xs font-mono border outline-none ${dark ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'}`}
                  />
                  <button
                    onClick={() => { loadLibrary(commitInput); setCommitOpen(false); }}
                    className="px-2.5 py-1 rounded text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500"
                  >
                    Load
                  </button>
                </div>
                <div className="flex gap-1.5">
                  {PRESET_COMMITS.map((c) => (
                    <button
                      key={c}
                      onClick={() => { setCommitInput(c); loadLibrary(c); setCommitOpen(false); }}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono border ${c === commit ? 'border-indigo-500 text-indigo-400' : 'border-slate-500/30 opacity-70 hover:opacity-100'}`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Template Switcher */}
          <div className="hidden md:flex items-center gap-1 ml-2 pl-2 border-l border-slate-500/20">
            {[
              { id: 'calculus', label: 'Calculus & Taylor' },
              { id: 'complex', label: 'Complex Plane' },
              { id: 'blank', label: 'Blank' },
            ].map((tpl) => (
              <button
                key={tpl.id}
                onClick={() => {
                  const t = getTemplate(tpl.id);
                  setNodes(t.nodes);
                  setEdges(t.edges);
                  setFrames(t.frames);
                  setAnnotations(t.annotations);
                  setSelectedId(null);
                  setTimeout(fitView, 50);
                }}
                className="px-2 py-1 rounded text-xs opacity-75 hover:opacity-100 hover:bg-slate-500/10"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => { setAnnotateMode((m) => !m); setAnnotateFrom(null); }}
            className={`flex items-center gap-1 px-2 py-1 rounded text-xs border ${annotateMode ? 'bg-amber-500/20 border-amber-500 text-amber-400' : 'border-transparent hover:bg-slate-500/10'}`}
            title="Draw non-computational annotation arrow between blocks"
          >
            <CornerDownRight className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Annotate</span>
          </button>

          <button
            onClick={() => setNodes((prev) => autoArrangeDAG(prev, edges))}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs hover:bg-slate-500/10"
            title="Auto-Arrange DAG Layout"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Auto-Layout</span>
          </button>

          <button
            onClick={() => setSnapToGrid((s) => !s)}
            className={`p-1.5 rounded ${snapToGrid ? 'text-indigo-400 bg-indigo-500/15' : 'opacity-60 hover:opacity-100'}`}
            title="Toggle Snap-to-Grid"
          >
            <Grid className="w-4 h-4" />
          </button>

          <button onClick={handleExportJson} className="p-1.5 rounded hover:bg-slate-500/10" title="Export JSON">
            <Download className="w-4 h-4" />
          </button>
          <label className="p-1.5 rounded hover:bg-slate-500/10 cursor-pointer" title="Import NanoFlow / NanoLab JSON">
            <Upload className="w-4 h-4" />
            <input type="file" accept=".json" onChange={handleImportJson} className="hidden" />
          </label>

          {/* Settings Popover */}
          <div className="relative">
            <button
              onClick={() => setSettingsOpen((o) => !o)}
              className={`p-1.5 rounded ${settingsOpen ? 'bg-indigo-500/20 text-indigo-400' : 'hover:bg-slate-500/10'}`}
              title="Graph Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            {settingsOpen && (
              <div className={`absolute right-0 mt-2 w-72 p-3.5 rounded-xl border shadow-2xl z-50 space-y-3 text-xs ${panelBg}`}>
                <div className="font-semibold text-sm">Graph & Reactivity</div>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Allow Feedback Loops (Cycles)</span>
                  <input
                    type="checkbox"
                    checked={settings.allowCycles}
                    onChange={(e) => setSettings((s) => ({ ...s, allowCycles: e.target.checked }))}
                    className="accent-indigo-500"
                  />
                </label>
                <div className="space-y-1">
                  <div className="opacity-70">Variable Scope Mode</div>
                  <select
                    value={settings.scopeMode}
                    onChange={(e) => setSettings((s) => ({ ...s, scopeMode: e.target.value }))}
                    className={`w-full px-2 py-1 rounded border text-xs ${dark ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'}`}
                  >
                    <option value="hybrid">Hybrid (Wires + Shared Slider Scope)</option>
                    <option value="explicit">Explicit Wires Only</option>
                  </select>
                </div>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Show Minimap</span>
                  <input
                    type="checkbox"
                    checked={showMinimap}
                    onChange={(e) => setShowMinimap(e.target.checked)}
                    className="accent-indigo-500"
                  />
                </label>
              </div>
            )}
          </div>

          <button
            onClick={() => setDark((d) => !d)}
            className="p-1.5 rounded hover:bg-slate-500/10"
            title="Toggle Dark / Light Mode"
          >
            {dark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-600" />}
          </button>

          <button
            onClick={() => setRightOpen((o) => !o)}
            className="p-1.5 rounded hover:bg-slate-500/10"
            title="Toggle Docked Inspector"
          >
            {rightOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE AREA */}
      <div className="flex-1 flex min-h-0 relative">
        {/* LEFT BLOCK PALETTE */}
        <aside className={`${leftOpen ? 'w-48' : 'w-11'} border-r transition-all flex flex-col shrink-0 z-20 ${panelBg}`}>
          <div className="p-2 flex items-center justify-between border-b border-slate-500/15">
            {leftOpen && <span className="text-[11px] font-semibold uppercase tracking-wider opacity-60">Blocks</span>}
            <button onClick={() => setLeftOpen((o) => !o)} className="p-1 rounded hover:bg-slate-500/10 mx-auto">
              {leftOpen ? <ChevronRight className="w-3.5 h-3.5 rotate-180" /> : <Plus className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            {Object.entries(NODE_META).map(([type, meta]) => (
              <button
                key={type}
                onClick={() => addNode(type)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors ${
                  dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                }`}
                title={`Add ${meta.label}`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: meta.accent }} />
                {leftOpen && <span className="truncate">{meta.label}</span>}
              </button>
            ))}
            <div className="pt-2 mt-2 border-t border-slate-500/15">
              <button
                onClick={addFrame}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors ${
                  dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                }`}
                title="Add Group Frame"
              >
                <Frame className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                {leftOpen && <span>Group Frame</span>}
              </button>
            </div>
          </div>
        </aside>

        {/* INFINITE CANVAS VIEWPORT */}
        <div
          ref={canvasWrapRef}
          className="flex-1 relative overflow-hidden cursor-grab active:cursor-grabbing"
          style={{
            backgroundImage: `radial-gradient(${dark ? '#1e2638' : '#cbd5e1'} 1.25px, transparent 1.25px)`,
            backgroundSize: `${GRID_SIZE * vp.zoom}px ${GRID_SIZE * vp.zoom}px`,
            backgroundPosition: `${vp.x}px ${vp.y}px`,
          }}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onWheel={handleCanvasWheel}
          onDoubleClick={(e) => {
            const pt = screenToWorld(e.clientX, e.clientY);
            setQuickAdd({ sx: e.clientX, sy: e.clientY, wx: pt.x, wy: pt.y });
          }}
        >
          {/* TRANSFORMED WORLD LAYER */}
          <div
            className="absolute inset-0 origin-top-left"
            style={{ transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` }}
          >
            {/* GROUP FRAMES */}
            {frames.map((fr) => {
              const ft = FRAME_THEMES[fr.color] || FRAME_THEMES.indigo;
              return (
                <div
                  key={fr.id}
                  style={{
                    left: fr.x,
                    top: fr.y,
                    width: fr.w,
                    height: fr.h,
                    borderColor: ft.border,
                    background: dark ? ft.bgDark : ft.bgLight,
                  }}
                  className="absolute rounded-2xl border-2 border-dashed"
                >
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const children = nodes
                        .filter((n) => n.x >= fr.x && n.y >= fr.y && n.x + (n.w || 280) <= fr.x + fr.w && n.y + (n.h || 180) <= fr.y + fr.h)
                        .map((n) => ({ id: n.id, x: n.x, y: n.y }));
                      dragFrameRef.current = { id: fr.id, startX: e.clientX, startY: e.clientY, origX: fr.x, origY: fr.y, childOrigins: children };
                    }}
                    className="flex items-center justify-between px-3 py-1.5 cursor-move"
                  >
                    <input
                      value={fr.title}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => setFrames((prev) => prev.map((f) => (f.id === fr.id ? { ...f, title: e.target.value } : f)))}
                      style={{ color: ft.text }}
                      className="bg-transparent font-bold text-xs outline-none w-56"
                    />
                    <div className="flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
                      {Object.keys(FRAME_THEMES).map((c) => (
                        <button
                          key={c}
                          onClick={() => setFrames((prev) => prev.map((f) => (f.id === fr.id ? { ...f, color: c } : f)))}
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ background: FRAME_THEMES[c].border }}
                        />
                      ))}
                      <button
                        onClick={() => setFrames((prev) => prev.filter((f) => f.id !== fr.id))}
                        className="ml-1 opacity-50 hover:opacity-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {/* Frame Resize Handle */}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      resizeRef.current = { kind: 'frame', id: fr.id, startX: e.clientX, startY: e.clientY, origW: fr.w, origH: fr.h };
                    }}
                    className="absolute right-1 bottom-1 w-4 h-4 cursor-nwse-resize opacity-40 hover:opacity-100"
                  />
                </div>
              );
            })}

            {/* SVG WIRES & ANNOTATIONS LAYER */}
            <svg className="absolute inset-0 overflow-visible pointer-events-none" width="1" height="1">
              {/* Computational Bezier Wires */}
              {edges.map((edge) => {
                const src = nodes.find((n) => n.id === edge.from);
                const dst = nodes.find((n) => n.id === edge.to);
                if (!src || !dst) return null;
                const p1 = getPortPosition(src, edge.fromPort, true);
                const p2 = getPortPosition(dst, edge.toPort, false);
                const dx = Math.max(60, Math.abs(p2.x - p1.x) * 0.5);
                const d = `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
                const portMeta = NODE_META[src.type]?.outputs.find((p) => p.id === edge.fromPort);
                const color = PORT_COLORS[portMeta?.type || 'expr'];
                const midX = (p1.x + p2.x) / 2;
                const midY = (p1.y + p2.y) / 2;
                const isHov = hoveredEdgeId === edge.id;

                return (
                  <g key={edge.id} className="pointer-events-auto">
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={16}
                      onMouseEnter={() => setHoveredEdgeId(edge.id)}
                      onMouseLeave={() => setHoveredEdgeId(null)}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth={isHov ? 3.5 : 2.2}
                      strokeOpacity={isHov ? 1 : 0.78}
                    />
                    {isHov && (
                      <g
                        transform={`translate(${midX}, ${midY})`}
                        className="cursor-pointer"
                        onClick={() => setEdges((prev) => prev.filter((e) => e.id !== edge.id))}
                        onMouseEnter={() => setHoveredEdgeId(edge.id)}
                      >
                        <circle r={10} fill="#ef4444" />
                        <text textAnchor="middle" dy="3.5" fill="#fff" fontSize="12" fontWeight="bold">×</text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Active Wiring Preview */}
              {wiring && (() => {
                const src = nodes.find((n) => n.id === wiring.fromId);
                if (!src) return null;
                const p1 = getPortPosition(src, wiring.fromPort, true);
                const dx = Math.max(50, Math.abs(wiring.mx - p1.x) * 0.5);
                const d = `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${wiring.mx - dx} ${wiring.my}, ${wiring.mx} ${wiring.my}`;
                return (
                  <path
                    d={d}
                    fill="none"
                    stroke={PORT_COLORS[wiring.fromType] || '#6366f1'}
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                  />
                );
              })()}

              {/* Non-Computational Annotation Arrows */}
              {annotations.map((ann) => {
                const src = nodes.find((n) => n.id === ann.from);
                const dst = nodes.find((n) => n.id === ann.to);
                if (!src || !dst) return null;
                const x1 = src.x + (src.w || 260) / 2;
                const y1 = src.y + (src.h || 160) / 2;
                const x2 = dst.x + (dst.w || 260) / 2;
                const y2 = dst.y + (dst.h || 160) / 2;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                return (
                  <g key={ann.id} className="pointer-events-auto">
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#f59e0b" strokeWidth={2} strokeDasharray="6 5" />
                    <g transform={`translate(${mx}, ${my})`} className="cursor-pointer" onClick={() => setAnnotations((p) => p.filter((a) => a.id !== ann.id))}>
                      <rect x={-48} y={-11} width={96} height={22} rx={6} fill={dark ? '#1e293b' : '#fff'} stroke="#f59e0b" />
                      <text textAnchor="middle" dy="3.5" fill={dark ? '#fde68a' : '#b45309'} fontSize="10" fontFamily="monospace">
                        {ann.label} ×
                      </text>
                    </g>
                  </g>
                );
              })}
            </svg>

            {/* NODES */}
            {nodes.map((node) => {
              const meta = NODE_META[node.type];
              const isSelected = selectedId === node.id;
              return (
                <div
                  key={node.id}
                  style={{ left: node.x, top: node.y, width: node.w, minHeight: node.h }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (annotateMode) {
                      if (!annotateFrom) {
                        setAnnotateFrom(node.id);
                      } else if (annotateFrom !== node.id) {
                        setAnnotations((prev) => [...prev, { id: uid('ann'), from: annotateFrom, to: node.id, label: 'note' }]);
                        setAnnotateFrom(null);
                        setAnnotateMode(false);
                      }
                      return;
                    }
                    setSelectedId(node.id);
                  }}
                  className={`absolute rounded-xl border shadow-lg flex flex-col transition-shadow ${cardBg} ${
                    isSelected ? 'ring-2 ring-indigo-500 shadow-indigo-500/15' : ''
                  } ${annotateFrom === node.id ? 'ring-2 ring-amber-400' : ''}`}
                >
                  {/* Node Header (Drag Handle) */}
                  <div
                    onPointerDown={(e) => {
                      if (annotateMode) return;
                      e.stopPropagation();
                      setSelectedId(node.id);
                      dragNodeRef.current = { id: node.id, startX: e.clientX, startY: e.clientY, origX: node.x, origY: node.y };
                    }}
                    className={`px-3 py-1.5 flex items-center justify-between border-b cursor-move rounded-t-xl ${
                      dark ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50/80'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full" style={{ background: meta.accent }} />
                      <span className="text-[11px] font-bold tracking-wide uppercase opacity-85">{meta.label}</span>
                    </div>
                    <div className="flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
                      {node.type !== 'inspector' && node.type !== 'note' && (
                        <button
                          onClick={() => pinInspectorForNode(node.id)}
                          className="p-0.5 rounded opacity-45 hover:opacity-100 hover:text-violet-400"
                          title="Pin Inspector Block"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        onClick={() => deleteNode(node.id)}
                        className="p-0.5 rounded opacity-45 hover:opacity-100 hover:text-rose-400"
                        title="Delete Block"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Node Content */}
                  <div className="p-3 flex-1 flex flex-col">
                    {renderNodeBody(node)}
                  </div>

                  {/* Input Ports */}
                  {meta.inputs.map((port, idx) => {
                    const spacing = Math.min(34, ((node.h || 180) - 56) / Math.max(1, meta.inputs.length));
                    const top = 52 + idx * spacing;
                    return (
                      <div
                        key={port.id}
                        style={{ top: top - 7, left: -7 }}
                        onPointerUp={(e) => handlePortPointerUp(e, node.id, port, false)}
                        className="absolute flex items-center group"
                        title={`Input: ${port.label} (${port.type})`}
                      >
                        <div
                          className="w-3.5 h-3.5 rounded-full border-2 cursor-crosshair transition-transform group-hover:scale-125"
                          style={{
                            background: dark ? '#0b0e14' : '#ffffff',
                            borderColor: PORT_COLORS[port.type],
                          }}
                        />
                        <span className="ml-1.5 text-[9px] font-mono opacity-0 group-hover:opacity-80 pointer-events-none">
                          {port.label}
                        </span>
                      </div>
                    );
                  })}

                  {/* Output Ports */}
                  {meta.outputs.map((port, idx) => {
                    const spacing = Math.min(34, ((node.h || 180) - 56) / Math.max(1, meta.outputs.length));
                    const top = 52 + idx * spacing;
                    return (
                      <div
                        key={port.id}
                        style={{ top: top - 7, right: -7 }}
                        onPointerDown={(e) => handlePortPointerDown(e, node.id, port, true)}
                        className="absolute flex items-center group"
                        title={`Output: ${port.label} (${port.type})`}
                      >
                        <span className="mr-1.5 text-[9px] font-mono opacity-0 group-hover:opacity-80 pointer-events-none">
                          {port.label}
                        </span>
                        <div
                          className="w-3.5 h-3.5 rounded-full border-2 cursor-crosshair transition-transform group-hover:scale-125"
                          style={{
                            background: PORT_COLORS[port.type],
                            borderColor: dark ? '#0b0e14' : '#ffffff',
                          }}
                        />
                      </div>
                    );
                  })}

                  {/* Resize Handle for Plot, Inspector, Note */}
                  {['plot', 'inspector', 'note'].includes(node.type) && (
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        resizeRef.current = { kind: 'node', id: node.id, startX: e.clientX, startY: e.clientY, origW: node.w, origH: node.h };
                      }}
                      className="absolute right-1 bottom-1 w-3.5 h-3.5 cursor-nwse-resize opacity-35 hover:opacity-100"
                      style={{
                        borderRight: '2px solid currentColor',
                        borderBottom: '2px solid currentColor',
                        borderRadius: '0 0 4px 0',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* BOTTOM-LEFT ZOOM CONTROLS */}
          <div className={`absolute bottom-3 left-3 flex items-center gap-1 px-2 py-1 rounded-xl border shadow-lg z-20 ${panelBg}`}>
            <button onClick={() => setVp((v) => ({ ...v, zoom: Math.max(0.2, v.zoom * 0.85) }))} className="p-1 rounded hover:bg-slate-500/10" title="Zoom Out"><ZoomOut className="w-3.5 h-3.5" /></button>
            <button onClick={() => setVp((v) => ({ ...v, zoom: 1 }))} className="px-1.5 text-[11px] font-mono opacity-80 hover:opacity-100">{Math.round(vp.zoom * 100)}%</button>
            <button onClick={() => setVp((v) => ({ ...v, zoom: Math.min(2.5, v.zoom * 1.15) }))} className="p-1 rounded hover:bg-slate-500/10" title="Zoom In"><ZoomIn className="w-3.5 h-3.5" /></button>
            <button onClick={fitView} className="p-1 rounded hover:bg-slate-500/10 ml-1 border-l border-slate-500/20 pl-2" title="Fit View"><Maximize2 className="w-3.5 h-3.5" /></button>
          </div>

          {/* BOTTOM-RIGHT MINIMAP */}
          {showMinimap && (
            <div className={`absolute bottom-3 right-3 w-44 h-28 rounded-xl border shadow-lg overflow-hidden z-20 ${panelBg}`}>
              <svg className="w-full h-full" viewBox="-100 -100 2000 1100">
                {frames.map((f) => (
                  <rect key={f.id} x={f.x} y={f.y} width={f.w} height={f.h} fill={FRAME_THEMES[f.color]?.bgDark || 'rgba(99,102,241,0.1)'} stroke={FRAME_THEMES[f.color]?.border || '#6366f1'} strokeWidth={12} rx={16} />
                ))}
                {nodes.map((n) => (
                  <rect key={n.id} x={n.x} y={n.y} width={n.w || 280} height={n.h || 180} fill={NODE_META[n.type]?.accent || '#6366f1'} fillOpacity={0.75} rx={14} />
                ))}
              </svg>
            </div>
          )}

          {/* DOUBLE-CLICK QUICK-ADD MENU */}
          {quickAdd && (
            <div
              style={{ left: Math.min(window.innerWidth - 220, quickAdd.sx), top: Math.min(window.innerHeight - 300, quickAdd.sy) }}
              className={`fixed w-48 p-2 rounded-xl border shadow-2xl z-50 ${panelBg}`}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="text-[10px] font-semibold uppercase opacity-50 px-2 pb-1">Quick Add Block</div>
              <div className="max-h-56 overflow-y-auto space-y-0.5">
                {Object.entries(NODE_META).map(([type, meta]) => (
                  <button
                    key={type}
                    onClick={() => addNode(type, quickAdd.wx, quickAdd.wy)}
                    className="w-full flex items-center gap-2 px-2 py-1 rounded text-xs hover:bg-indigo-500/15"
                  >
                    <span className="w-2 h-2 rounded-full" style={{ background: meta.accent }} />
                    <span>{meta.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* TOAST NOTIFICATION */}
          {toast && (
            <div className={`absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-2 rounded-xl border shadow-xl text-xs font-medium flex items-center gap-2 z-50 ${
              toast.type === 'error' ? 'bg-rose-950/90 border-rose-500/60 text-rose-200' : 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200'
            }`}>
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{toast.text}</span>
            </div>
          )}
        </div>

        {/* RIGHT DOCKED INSPECTOR */}
        {rightOpen && (
          <aside className={`w-80 border-l flex flex-col shrink-0 z-20 ${panelBg}`}>
            <div className="p-2.5 border-b border-slate-500/15 flex items-center justify-between">
              <div className="flex gap-1 text-xs">
                {[
                  { id: 'ast', label: 'AST Tree' },
                  { id: 'steps', label: 'Derivation' },
                  { id: 'scope', label: 'Scope' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setDockTab(t.id)}
                    className={`px-2.5 py-1 rounded-md font-medium ${dockTab === t.id ? 'bg-indigo-500/20 text-indigo-400' : 'opacity-60 hover:opacity-100'}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {selectedNode && selectedNode.type !== 'inspector' && (
                <button
                  onClick={() => pinInspectorForNode(selectedNode.id)}
                  className="p-1 rounded hover:bg-slate-500/10 text-violet-400"
                  title="Pin this Inspector to Canvas"
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {dockTab === 'scope' ? (
                <div className="space-y-2">
                  <div className="text-[11px] opacity-60">
                    Active Slider Scope ({settings.scopeMode === 'hybrid' ? 'Hybrid Shared' : 'Explicit Wires Only'})
                  </div>
                  {Object.keys(evalResults.globalScope).length === 0 ? (
                    <div className="text-xs opacity-45">No active sliders on canvas.</div>
                  ) : (
                    Object.entries(evalResults.globalScope).map(([k, v]) => (
                      <div key={k} className={`flex items-center justify-between px-3 py-2 rounded-lg font-mono text-xs ${dark ? 'bg-slate-900' : 'bg-slate-100'}`}>
                        <span className="text-emerald-400 font-bold">{k}</span>
                        <span>{v}</span>
                      </div>
                    ))
                  )}
                </div>
              ) : !selectedNode ? (
                <div className="text-xs opacity-45 text-center py-10">
                  Select any block on the canvas to inspect its live BigInt AST and derivation steps.
                </div>
              ) : dockTab === 'ast' ? (
                <div className="space-y-3">
                  <div className="text-[11px] font-semibold opacity-70">
                    {NODE_META[selectedNode.type]?.label} — Simplified AST
                  </div>
                  <div className={`p-2.5 rounded-xl border overflow-x-auto ${dark ? 'bg-[#0b0e14] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    {selectedRes?.ast ? (
                      <AstTreeNode node={selectedRes.ast} dark={dark} />
                    ) : (
                      <span className="text-xs opacity-45">No AST output for this block.</span>
                    )}
                  </div>
                  {selectedRes?.text && (
                    <div className={`p-2.5 rounded-xl border ${dark ? 'bg-[#0b0e14] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                      <div className="text-[10px] uppercase opacity-50 mb-1">Canonical String</div>
                      <div className="font-mono text-xs break-all">{selectedRes.text}</div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold opacity-70">Step-by-Step Derivation</div>
                  {selectedRes?.steps?.length ? (
                    selectedRes.steps.map((s, i) => (
                      <div key={i} className={`p-2.5 rounded-xl border ${dark ? 'bg-[#0b0e14] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                        <div className="text-[10px] opacity-60 mb-1">{i + 1}. {s.title}</div>
                        <div className="overflow-x-auto overflow-y-hidden"><KatexMath tex={s.latex} /></div>
                      </div>
                    ))
                  ) : (
                    <div className="text-xs opacity-45">No derivation steps for this block.</div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
