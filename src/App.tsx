import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play, Pause, Plus, ZoomIn, ZoomOut, Maximize2, Grid, Settings,
  Sun, Moon, Download, Upload, LayoutGrid,
  Frame, Pin, X,
  AlertTriangle, ChevronRight,
  PanelRightClose, PanelRightOpen,
  CornerDownRight
} from 'lucide-react';
import {
  DEFAULT_COMMIT, PRESET_COMMITS, GRID_SIZE, STORAGE_KEY, PORT_COLORS,
  FRAME_THEMES, NODE_META, isPortCompatible, isValidSymbol, uid,
} from './constants';
import { astToInputString, astToLatex } from './math/ast';
import { makeOpts, substituteAndSimplify, differentiateExpr, taylorExpandExpr } from './math/calculus';
import { evalNumeric, evalComplex } from './math/evaluators';
import { solveEquation } from './math/solver';
import { getTemplate } from './templates';
import { wouldCreateCycle, topoSort, autoArrangeDAG } from './graph';
import { ensureKatexLoaded, KatexMath } from './components/KatexMath';
import { AstTreeNode } from './components/AstTreeNode';
import { RichNoteRenderer } from './components/RichNoteRenderer';
import { InteractivePlotCanvas } from './components/InteractivePlotCanvas';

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
