import React, { useLayoutEffect, useRef, useState } from 'react';

// --- BEAMER OHNE SCROLLEN ---
// Ist der Inhalt höher als das Fenster, wird alles gleichmäßig verkleinert (inkl. Umbruch in der breiteren Fläche),
// bis es komplett sichtbar ist. Passt es von selbst, bleibt alles in Originalgröße.
const MIN_SCALE = 0.35;

export function BeamerFit({ children, deps = [] }) {
  const outer = useRef(null);
  const inner = useRef(null);
  const [scale, setScale] = useState(1);
  const [avail, setAvail] = useState(null);
  const busy = useRef(false);

  const fit = () => {
    const o = outer.current, i = inner.current;
    if (!o || !i || busy.current) return;
    busy.current = true;
    const padBottom = o.parentElement ? parseFloat(getComputedStyle(o.parentElement).paddingBottom) || 0 : 0;
    const available = Math.max(200, window.innerHeight - o.getBoundingClientRect().top - padBottom - 4);
    // Höhe des Inhalts bei Maßstab s messen (breitere Fläche → anderer Umbruch)
    const heightAt = (s) => { i.style.width = `${100 / s}%`; return i.scrollHeight * s; };
    let s = 1;
    if (heightAt(1) > available) {
      let lo = MIN_SCALE, hi = 1;
      for (let k = 0; k < 9; k++) { const mid = (lo + hi) / 2; if (heightAt(mid) > available) hi = mid; else lo = mid; }
      s = Math.floor(lo * 100) / 100;
    }
    i.style.width = `${100 / s}%`;
    setScale(s);
    setAvail(available);
    requestAnimationFrame(() => { busy.current = false; });
  };

  useLayoutEffect(() => {
    fit();
    const onResize = () => fit();
    window.addEventListener('resize', onResize);
    // Inhalte ändern sich (Bilder laden, Antworten kommen rein) → neu anpassen
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fit()) : null;
    if (ro && inner.current) ro.observe(inner.current);
    const t = setInterval(fit, 1500); // Sicherheitsnetz für nachladende Inhalte
    return () => { window.removeEventListener('resize', onResize); if (ro) ro.disconnect(); clearInterval(t); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={outer} style={{ height: avail ? avail : 'auto', overflow: 'hidden', position: 'relative' }}>
      <div ref={inner} style={{ transform: scale < 1 ? `scale(${scale})` : 'none', transformOrigin: 'top left', width: '100%' }}>
        {children}
      </div>
    </div>
  );
}

// Nur im Beamer-Fenster anpassen – Moderation bleibt normal scrollbar
export const MaybeBeamerFit = ({ on, deps, children }) => (on ? <BeamerFit deps={deps}>{children}</BeamerFit> : children);
