import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useResolvedImage } from '../lib/images';
import { checkGridEntry, countGridSolutions, gridSums, isSlideSolved, makeGrid, shuffleSlide, slideMove } from '../lib/puzzles';
import { vibrate } from '../lib/helpers';

// Bild mittig quadratisch zuschneiden (damit die Teile nicht verzerrt sind)
const useSquareImage = (src) => {
  const resolved = useResolvedImage(src);
  const [square, setSquare] = useState(null);
  useEffect(() => {
    setSquare(null);
    if (!resolved) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const s = Math.min(img.naturalWidth, img.naturalHeight);
        const size = Math.min(900, s);
        const c = document.createElement('canvas');
        c.width = size; c.height = size;
        c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
        setSquare(c.toDataURL('image/jpeg', 0.85));
      } catch (e) { setSquare(resolved); } // fremdes Bild ohne Freigabe → unzugeschnitten
    };
    img.onerror = () => setSquare(resolved);
    img.src = resolved;
  }, [resolved]);
  return square;
};

// ---------- Schiebepuzzle (Handy) ----------
// state: { tiles, moves } – wird vom Elternteil gehalten, damit Fortschritt beim Hin- und Herwechseln bleibt
export function SlidePuzzle({ riddle, state, setState, onSolved, disabled }) {
  const n = riddle.slideSize === 4 ? 4 : 3;
  const img = useSquareImage(riddle.imgUrl);
  const start = useMemo(() => shuffleSlide(n, riddle.id), [n, riddle.id]);
  const tiles = state?.tiles?.length === n * n ? state.tiles : start;
  const moves = state?.moves || 0;
  const [peek, setPeek] = useState(false);
  const [nums, setNums] = useState(false);
  const solved = isSlideSolved(tiles);

  // Gelöst → einmalig melden
  const firedRef = useRef(false);
  const onSolvedRef = useRef(onSolved);
  onSolvedRef.current = onSolved;
  useEffect(() => {
    if (!solved || firedRef.current) return;
    firedRef.current = true;
    vibrate([60, 40, 120]);
    const t = setTimeout(() => onSolvedRef.current && onSolvedRef.current(), 900);
    return () => clearTimeout(t);
  }, [solved]);

  const tap = (pos) => {
    if (disabled || solved) return;
    const next = slideMove(tiles, n, pos);
    if (!next) { vibrate(20); return; }
    setState({ tiles: next, moves: moves + 1 });
  };

  if (!img) return <div className="w-full aspect-square rounded-2xl bg-slate-100 animate-pulse flex items-center justify-center text-slate-400 font-bold">Puzzle lädt …</div>;
  const size = 100 / n;
  return (
    <div className="space-y-3">
      <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-[#14284B] shadow-inner select-none touch-manipulation">
        {tiles.map((t, pos) => {
          if (t === n * n - 1 && !solved) return null;
          const r = Math.floor(pos / n), c = pos % n, tr = Math.floor(t / n), tc = t % n;
          return (
            <button key={t} onClick={() => tap(pos)} aria-label={`Teil ${t + 1}`}
              className="absolute transition-all duration-150 ease-out"
              style={{
                left: `${c * size}%`, top: `${r * size}%`, width: `${size}%`, height: `${size}%`, padding: solved ? 0 : 1.5,
              }}>
              <span className="block w-full h-full rounded-[6px]" style={{
                backgroundImage: `url(${img})`, backgroundSize: `${n * 100}% ${n * 100}%`,
                backgroundPosition: `${(tc / (n - 1)) * 100}% ${(tr / (n - 1)) * 100}%`,
                borderRadius: solved ? 0 : 6, boxShadow: solved ? 'none' : 'inset 0 0 0 1px rgba(255,255,255,0.35)',
              }} />
              {nums && !solved && <span className="absolute top-1 left-1 min-w-[1.4rem] h-[1.4rem] px-1 rounded-full text-xs font-black flex items-center justify-center" style={{ background: 'rgba(20,40,75,.85)', color: '#fff' }}>{t + 1}</span>}
            </button>
          );
        })}
        {peek && <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover pointer-events-none" />}
        {solved && <div className="absolute inset-x-0 bottom-0 bg-emerald-500/90 text-white text-center font-black py-2">🧩 Geschafft!</div>}
      </div>
      {!solved && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-slate-400 font-bold">{moves} Züge</span>
          <button onPointerDown={() => setPeek(true)} onPointerUp={() => setPeek(false)} onPointerLeave={() => setPeek(false)} className="px-3 py-2 rounded-xl bg-[#F4E9D4] font-bold text-[#14284B]">👁️ Gedrückt halten: Vorlage</button>
          <button onClick={() => setNums(x => !x)} className={`px-3 py-2 rounded-xl font-bold ${nums ? 'bg-[#14284B] text-white' : 'bg-slate-100 text-slate-500'}`} title="Nummern auf den Teilen ein/aus">#</button>
          <button onClick={() => { if (window.confirm('Puzzle neu mischen?')) setState({ tiles: start, moves: 0 }); }} className="px-3 py-2 rounded-xl bg-slate-100 font-bold text-slate-500">🔄</button>
        </div>
      )}
      {!solved && <p className="text-xs text-slate-400 text-center">Tippt auf ein Teil neben der Lücke, um es zu verschieben. Am Ende bleibt das Feld unten rechts frei. Mit # seht ihr die Nummern der Teile (1 = oben links).</p>}
    </div>
  );
}

// ---------- Kapitänsrechnung (Handy) ----------
export function GridPuzzle({ riddle, state, setState, onSolved, disabled }) {
  const grid = riddle.grid;
  const n = grid.n;
  const entry = Array.isArray(state) && state.length === n * n ? state : grid.cells.map(() => '');
  const target = gridSums(grid);
  const res = checkGridEntry(grid, entry);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (res.solved && !done) { setDone(true); vibrate([60, 40, 120]); setTimeout(onSolved, 900); }
  }, [res.solved]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i, v) => {
    const d = String(v).replace(/[^1-9]/g, '').slice(-1);
    const next = [...entry]; next[i] = d; setState(next);
    if (d) { const nextInput = document.querySelector(`[data-grid-cell="${i + 1}"]`); if (nextInput) nextInput.focus(); }
  };
  const sumCls = (st) => st === 'ok' ? 'bg-emerald-500 text-white' : st === 'bad' ? 'bg-[#D93A2B] text-white' : 'bg-[#14284B] text-[#D4A12A]';
  const cell = n === 3 ? 'w-16 h-16 text-3xl' : 'w-12 h-12 text-2xl';

  return (
    <div className="space-y-3">
      <div className="flex justify-center">
        <div className="inline-grid gap-2" style={{ gridTemplateColumns: `repeat(${n + 1}, auto)` }}>
          {Array.from({ length: n }).map((_, r) => (
            <React.Fragment key={r}>
              {Array.from({ length: n }).map((__, c) => {
                const i = r * n + c;
                const given = grid.given[i];
                return given
                  ? <div key={i} className={`${cell} rounded-xl bg-[#F4E9D4] border-2 border-[#DCC7A0] flex items-center justify-center font-black text-[#14284B]`}>{grid.cells[i]}</div>
                  : <input key={i} data-grid-cell={i} inputMode="numeric" pattern="[1-9]*" maxLength={2} value={entry[i] || ''} disabled={disabled || res.solved}
                      onChange={e => set(i, e.target.value)} onFocus={e => e.target.select()}
                      className={`${cell} rounded-xl border-2 text-center font-black outline-none ${res.dupes[i] ? 'border-[#D93A2B] bg-red-50 text-[#D93A2B]' : res.solved ? 'border-emerald-400 bg-emerald-50 text-emerald-700' : 'border-[#E6D6B8] bg-white text-[#14284B] focus:border-[#D4A12A]'}`} />;
              })}
              <div className={`${cell} rounded-xl flex items-center justify-center font-black ${sumCls(res.rowState[r])}`} style={{ fontSize: n === 3 ? 22 : 18 }}>{target.rows[r]}</div>
            </React.Fragment>
          ))}
          {Array.from({ length: n }).map((_, c) => (
            <div key={'c' + c} className={`${cell} rounded-xl flex items-center justify-center font-black ${sumCls(res.colState[c])}`} style={{ fontSize: n === 3 ? 22 : 18 }}>{target.cols[c]}</div>
          ))}
          <div className={cell} />
        </div>
      </div>
      <p className="text-xs text-slate-500 text-center leading-relaxed">
        Tragt Zahlen von 1 bis 9 ein{grid.distinct ? ' – jede genau einmal' : ''}.<br />Die Zahlen am Rand sind die Summen der Zeilen und Spalten.
        {res.dupes.some(Boolean) && <b className="block text-[#D93A2B]">Doppelte Zahl!</b>}
      </p>
      {res.solved && <div className="bg-emerald-500 text-white text-center font-black py-2 rounded-xl">🔢 Alles stimmt!</div>}
    </div>
  );
}

// ---------- Gitter-Editor ----------
export function GridEditor({ grid, onChange }) {
  const g = grid && grid.n ? grid : makeGrid(3);
  useEffect(() => { if (!grid || !grid.n) onChange(g); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { n } = g;
  const sums = gridSums(g);
  const solutions = useMemo(() => {
    try { return countGridSolutions(g, 51); } catch (e) { return null; }
  }, [JSON.stringify(g)]); // eslint-disable-line react-hooks/exhaustive-deps
  const dupes = g.distinct ? g.cells.map((v, i) => g.cells.indexOf(v) !== i || g.cells.lastIndexOf(v) !== i) : [];
  const setCell = (i, v) => { const d = String(v).replace(/[^1-9]/g, '').slice(-1); const cells = [...g.cells]; cells[i] = d ? Number(d) : ''; onChange({ ...g, cells }); };
  const toggleGiven = (i) => { const given = [...g.given]; given[i] = !given[i]; onChange({ ...g, given }); };
  const openCount = g.given.filter(x => !x).length;

  return (
    <div className="bg-white border border-[#E6D6B8] rounded-xl p-3 space-y-3">
      <div className="flex flex-wrap gap-2 items-center text-sm">
        <select className="bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] font-semibold" value={n} onChange={e => onChange(makeGrid(Number(e.target.value)))}>
          <option value={3}>3 × 3</option><option value={4}>4 × 4 (schwerer)</option>
        </select>
        {n === 3 && <label className="flex items-center gap-2 font-semibold text-[#14284B]"><input type="checkbox" checked={!!g.distinct} onChange={e => onChange(makeGrid(3, Math.random(), e.target.checked))} /> Jede Zahl 1–9 nur einmal</label>}
        <button onClick={() => onChange(makeGrid(n, Math.random(), !!g.distinct))} className="ml-auto px-3 py-2 rounded-lg bg-[#F4E9D4] font-bold text-[#14284B]">🎲 Neu würfeln</button>
      </div>
      <div className="flex justify-center">
        <div className="inline-grid gap-1.5" style={{ gridTemplateColumns: `repeat(${n + 1}, auto)` }}>
          {Array.from({ length: n }).map((_, r) => (
            <React.Fragment key={r}>
              {Array.from({ length: n }).map((__, c) => {
                const i = r * n + c;
                return (
                  <div key={i} className="relative">
                    <input value={g.cells[i] ?? ''} onChange={e => setCell(i, e.target.value)} inputMode="numeric"
                      className={`w-12 h-12 rounded-lg border-2 text-center text-xl font-black outline-none ${dupes[i] ? 'border-[#D93A2B] text-[#D93A2B]' : g.given[i] ? 'bg-[#F4E9D4] border-[#DCC7A0] text-[#14284B]' : 'bg-white border-dashed border-slate-300 text-slate-400'}`} />
                    <button onClick={() => toggleGiven(i)} title={g.given[i] ? 'Wird vorgegeben – klicken zum Verstecken' : 'Versteckt – klicken zum Vorgeben'} className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white border border-[#E6D6B8] text-[10px] leading-none shadow">{g.given[i] ? '👁' : '?'}</button>
                  </div>
                );
              })}
              <div className="w-12 h-12 rounded-lg bg-[#14284B] text-[#D4A12A] flex items-center justify-center font-black">{sums.rows[r]}</div>
            </React.Fragment>
          ))}
          {sums.cols.map((s, c) => <div key={c} className="w-12 h-12 rounded-lg bg-[#14284B] text-[#D4A12A] flex items-center justify-center font-black">{s}</div>)}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Trag deine Lösung ein. Felder mit 👁 bekommen die Teams vorgegeben, Felder mit ? müssen sie ausrechnen ({openCount} offen). Summen rechnet die App selbst.
      </p>
      {openCount === 0 && <p className="text-xs font-bold text-[#D93A2B]">Mindestens ein Feld muss versteckt sein.</p>}
      {dupes.some(Boolean) && <p className="text-xs font-bold text-[#D93A2B]">Jede Zahl darf nur einmal vorkommen.</p>}
      {solutions !== null && openCount > 0 && !dupes.some(Boolean) && (
        <p className={`text-xs font-bold ${solutions === 1 ? 'text-emerald-600' : 'text-amber-600'}`}>
          {solutions === 1 ? '✓ Eindeutig lösbar.' : `${solutions > 50 ? 'Über 50' : solutions} mögliche Lösungen – jede richtige wird akzeptiert. Für eine eindeutige Lösung: ${n === 3 && !g.distinct ? '„jede Zahl nur einmal“ anhaken oder ' : ''}ein weiteres Feld vorgeben (👁).`}
        </p>
      )}
    </div>
  );
}
