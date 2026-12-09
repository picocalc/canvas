export function formatDecimalNode(node) {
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

export function astToInputString(node) {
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

export function getPrecedence(node) {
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

export function astToLatex(node, parentPrec = 0) {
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
