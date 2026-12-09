export function factorialNum(n) {
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

export function evalNumeric(node, varsMap = {}) {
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

export const cAdd = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
export const cSub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
export const cMul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const cDiv = (a, b) => {
  const den = b.re * b.re + b.im * b.im;
  if (den === 0) return { re: NaN, im: NaN };
  return { re: (a.re * b.re + a.im * b.im) / den, im: (a.im * b.re - a.re * b.im) / den };
};
export const cAbs = (z) => Math.hypot(z.re, z.im);
export const cArg = (z) => Math.atan2(z.im, z.re);
export const cExp = (z) => {
  const r = Math.exp(z.re);
  return { re: r * Math.cos(z.im), im: r * Math.sin(z.im) };
};
export const cLn = (z) => ({ re: Math.log(cAbs(z)), im: cArg(z) });
export const cPow = (a, b) => {
  if (a.re === 0 && a.im === 0) {
    if (b.re === 0 && b.im === 0) return { re: 1, im: 0 };
    return { re: 0, im: 0 };
  }
  return cExp(cMul(b, cLn(a)));
};

export function evalComplex(node, varsMap = {}) {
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
