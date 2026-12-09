import { KatexMath } from './KatexMath';

export function RichNoteRenderer({ content, dark }) {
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
