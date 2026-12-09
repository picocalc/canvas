import { astToInputString, astToLatex } from './ast';
import { diffAstToString, makeOpts, substituteAndSimplify } from './calculus';
import { evalComplex, evalNumeric } from './evaluators';

export function solveEquation(lib, rawExpr, v = 'x', complex = false) {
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
