export function getTemplate(name) {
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
          id: 'expr_z', type: 'expr', x: 410, y: 90, w: 280, h: 162,
          data: { expr: '(a + b*i)^2 / (1 - i)', complex: true },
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
        { id: 'e_c1', from: 'expr_z', fromPort: 'out', to: 'reim_1', toPort: 'in' },
        { id: 'e_c2', from: 'expr_z', fromPort: 'out', to: 'plot_c', toPort: 'exprs' },
        { id: 'e_c3', from: 'solve_c', fromPort: 'roots', to: 'plot_c', toPort: 'roots' },
        { id: 'e_c4', from: 'sl_a', fromPort: 'out', to: 'expr_z', toPort: 'vars' },
        { id: 'e_c5', from: 'sl_b', fromPort: 'out', to: 'expr_z', toPort: 'vars' },
      ],
      annotations: [],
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
        id: 'expr_f', type: 'expr', x: 355, y: 150, w: 280, h: 162,
        data: { expr: 'x^2 - a*x + 2', complex: false },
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
      { id: 'e0', from: 'sl_a', fromPort: 'out', to: 'expr_f', toPort: 'vars' },
      { id: 'e1', from: 'expr_f', fromPort: 'out', to: 'diff_1', toPort: 'in' },
      { id: 'e2', from: 'expr_f', fromPort: 'out', to: 'taylor_1', toPort: 'in' },
      { id: 'e3', from: 'sl_xo', fromPort: 'out', to: 'taylor_1', toPort: 'center' },
      { id: 'e4', from: 'expr_f', fromPort: 'out', to: 'solve_1', toPort: 'in' },
      { id: 'e5', from: 'expr_f', fromPort: 'out', to: 'plot_1', toPort: 'exprs' },
      { id: 'e6', from: 'diff_1', fromPort: 'out', to: 'plot_1', toPort: 'exprs' },
      { id: 'e7', from: 'taylor_1', fromPort: 'out', to: 'plot_1', toPort: 'exprs' },
      { id: 'e8', from: 'solve_1', fromPort: 'roots', to: 'plot_1', toPort: 'roots' },
      { id: 'e9', from: 'solve_1', fromPort: 'roots', to: 'insp_1', toPort: 'in' },
    ],
    annotations: [],
  };
}
