import { useEffect, useMemo, useState } from 'react';

let katexModuleCache = null;
let katexLoadPromise = null;

export function ensureKatexLoaded() {
  if (katexModuleCache) return Promise.resolve(katexModuleCache);
  if (!katexLoadPromise) {
    if (typeof document !== 'undefined' && !document.getElementById('katex-cdn-css')) {
      const link = document.createElement('link');
      link.id = 'katex-cdn-css';
      link.rel = 'stylesheet';
      link.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css';
      document.head.appendChild(link);
    }
    katexLoadPromise = import('https://esm.sh/katex@0.16.11')
      .then((mod) => {
        katexModuleCache = mod.default || mod;
        return katexModuleCache;
      })
      .catch(() => null);
  }
  return katexLoadPromise;
}

export function KatexMath({ tex, displayMode = false, className = '' }) {
  const [katexLib, setKatexLib] = useState(katexModuleCache);

  useEffect(() => {
    if (!katexLib) {
      ensureKatexLoaded().then((k) => {
        if (k) setKatexLib(k);
      });
    }
  }, [katexLib]);

  const html = useMemo(() => {
    if (!tex) return '';
    if (!katexLib) return null;
    try {
      return katexLib.renderToString(String(tex), {
        displayMode,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return null;
    }
  }, [katexLib, tex, displayMode]);

  if (!html) {
    return <span className={`font-mono text-xs ${className}`}>{tex}</span>;
  }
  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
