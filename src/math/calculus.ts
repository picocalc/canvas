import { astToInputString, astToLatex } from './ast';

export function makeOpts(lib, complex = false) {
  return {
    functions: lib.functions,
    constants: lib.constants,
    complex,
  };
}

export function substituteStringInAst(node, varExprMap) {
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

export function substituteAndSimplify(lib, exprOrAst, varExprMap, complex = false) {
  const opts = makeOpts(lib, complex);
  const parsed = typeof exprOrAst === 'string'
    ? lib.parse(exprOrAst, { functions: lib.functions })
    : exprOrAst;
  const subStr = substituteStringInAst(parsed, varExprMap);
  return lib.simplify(subStr, opts);
}

export function diffAstToString(node, v) {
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

export function astContainsSymbol(node, v) {
  if (!node) return false;
  if (node.type === 'SYMBOL') return node.name === v;
  if (node.left && astContainsSymbol(node.left, v)) return true;
  if (node.right && astContainsSymbol(node.right, v)) return true;
  if (node.args) return node.args.some((a) => astContainsSymbol(a, v));
  return false;
}

export function differentiateExpr(lib, ast, v = 'x', order = 1, complex = false) {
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

export function taylorExpandExpr(lib, ast, v = 'x', centerStr = '0', order = 3, complex = false) {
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
