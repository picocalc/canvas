export const DEFAULT_COMMIT = '9a0ccca';
export const PRESET_COMMITS = ['9a0ccca', '2f2c695', 'cd14db8'];
export const GRID_SIZE = 20;
export const STORAGE_KEY = 'nanoflow_workspace_v1';

export const PORT_COLORS = {
  expr: '#6366f1',  // indigo
  num: '#10b981',   // emerald
  roots: '#f59e0b', // amber
  any: '#a855f7',   // violet
};

export const CURVE_PALETTE = [
  '#818cf8', '#34d399', '#f59e0b', '#f472b6', '#38bdf8', '#a78bfa', '#fb7185'
];

export const FRAME_THEMES = {
  indigo: { border: '#6366f1', bgDark: 'rgba(99,102,241,0.07)', bgLight: 'rgba(99,102,241,0.06)', text: '#818cf8' },
  emerald: { border: '#10b981', bgDark: 'rgba(16,185,129,0.07)', bgLight: 'rgba(16,185,129,0.06)', text: '#34d399' },
  amber: { border: '#f59e0b', bgDark: 'rgba(245,158,11,0.07)', bgLight: 'rgba(245,158,11,0.06)', text: '#fbbf24' },
  rose: { border: '#f43f5e', bgDark: 'rgba(244,63,94,0.07)', bgLight: 'rgba(244,63,94,0.06)', text: '#fb7185' },
  slate: { border: '#64748b', bgDark: 'rgba(100,116,139,0.09)', bgLight: 'rgba(100,116,139,0.07)', text: '#94a3b8' },
};

export const NODE_META = {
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

export function isPortCompatible(outType, inType, accepts) {
  if (accepts && !accepts.includes(outType)) return false;
  if (inType === 'any' || outType === 'any') return true;
  if (outType === inType) return true;
  if (outType === 'num' && inType === 'expr') return true;
  if (outType === 'expr' && inType === 'num') return true;
  return false;
}

export function isValidSymbol(str) {
  return typeof str === 'string' && /^[a-z]+$/.test(str.trim());
}

export function uid(prefix = 'n') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}
