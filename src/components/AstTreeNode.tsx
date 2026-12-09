import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatDecimalNode } from '../math/ast';

export function AstTreeNode({ node, depth = 0, dark }) {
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
