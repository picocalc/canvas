import { useEffect, useRef, useState } from 'react';
import { CURVE_PALETTE } from '../constants';
import { evalComplex, evalNumeric } from '../math/evaluators';

export function InteractivePlotCanvas({ exprItems, rootItems, mode, showTangent, tangentX, dark }) {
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
