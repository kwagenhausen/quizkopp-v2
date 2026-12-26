import React, { useEffect, useMemo, useRef, useState } from 'react';
import { vibrate } from '../lib/helpers';
import { Sound } from '../lib/sound';

// --- DIE DREI SPIELHALLEN-SPIELE ---
// Jedes Spiel bekommt einen Startwert (seed) – alle Teams spielen dieselbe Folge – und meldet am Ende onFinish(score).

export const makeRng = (seedStr) => {
  let h = 2166136261;
  for (const ch of String(seedStr)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  if (!h) h = 1;
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
};

const Countdown = ({ onDone, text }) => {
  const [n, setN] = useState(3);
  useEffect(() => {
    if (n === 0) { onDone(); return; }
    Sound.tick();
    const t = setTimeout(() => setN(n - 1), 700);
    return () => clearTimeout(t);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="max-w-md mx-auto text-center py-16">
      <div className="text-slate-500 font-bold text-lg mb-4">{text}</div>
      <div className="text-[9rem] leading-none text-[#14284B]" style={{ fontFamily: "'DM Serif Display', serif" }}>{n || '⚓'}</div>
    </div>
  );
};

// ================= SIGNALFLAGGEN-MEMO =================
const B = '#1F4FA8', R = '#D93A2B', Y = '#F2C230', W = '#FFFFFF';
const F = (children) => <svg viewBox="0 0 60 40" width="100%" height="100%" preserveAspectRatio="none" style={{ display: 'block' }}>{children}</svg>;
export const FLAG_SET = [
  { key: 'E', name: 'Echo', svg: F(<><rect width="60" height="20" fill={B} /><rect y="20" width="60" height="20" fill={R} /></>) },
  { key: 'H', name: 'Hotel', svg: F(<><rect width="30" height="40" fill={W} /><rect x="30" width="30" height="40" fill={R} /></>) },
  { key: 'K', name: 'Kilo', svg: F(<><rect width="30" height="40" fill={Y} /><rect x="30" width="30" height="40" fill={B} /></>) },
  { key: 'X', name: 'X-ray', svg: F(<><rect width="60" height="40" fill={W} /><rect x="25" width="10" height="40" fill={B} /><rect y="15" width="60" height="10" fill={B} /></>) },
  { key: 'P', name: 'Papa', svg: F(<><rect width="60" height="40" fill={B} /><rect x="20" y="12" width="20" height="16" fill={W} /></>) },
  { key: 'N', name: 'November', svg: F(<>{[0, 1, 2, 3].flatMap(r => [0, 1, 2, 3].map(c => <rect key={`${r}${c}`} x={c * 15} y={r * 10} width="15" height="10" fill={(r + c) % 2 ? W : B} />))}</>) },
  { key: 'C', name: 'Charlie', svg: F(<>{[B, W, R, W, B].map((col, i) => <rect key={i} y={i * 8} width="60" height="8" fill={col} />)}</>) },
  { key: 'D', name: 'Delta', svg: F(<><rect width="60" height="40" fill={Y} /><rect y="10" width="60" height="20" fill={B} /></>) },
];

export function FlagMemoGame({ q, seed, onFinish }) {
  const flags = FLAG_SET.slice(0, Number(q?.flagCount) === 6 ? 6 : 8);
  const start = Math.min(6, Math.max(2, Number(q?.flagStart) || 3));
  const seq = useMemo(() => {
    const rnd = makeRng(seed); const out = [];
    while (out.length < 40) { const f = Math.floor(rnd() * flags.length); if (f !== out[out.length - 1]) out.push(f); }
    return out;
  }, [seed, flags.length]);
  const [stage, setStage] = useState('count'); // count | show | input | good | over
  const [len, setLen] = useState(start);
  const [showIdx, setShowIdx] = useState(-1);
  const [pos, setPos] = useState(0);
  const [wrong, setWrong] = useState(null);
  const done = useRef(false);

  // Folge vorführen
  useEffect(() => {
    if (stage !== 'show') return;
    const on = Math.max(450, 850 - (len - start) * 50), off = 220;
    let i = 0, t;
    const step = () => {
      if (i >= len) { setShowIdx(-1); setStage('input'); setPos(0); return; }
      setShowIdx(i); Sound.pop();
      t = setTimeout(() => { setShowIdx(-1); t = setTimeout(() => { i += 1; step(); }, off); }, on);
    };
    t = setTimeout(step, 500);
    return () => clearTimeout(t);
  }, [stage, len]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = (score) => { if (done.current) return; done.current = true; setTimeout(() => onFinish(score), 1400); };
  const tap = (f) => {
    if (stage !== 'input') return;
    if (f !== seq[pos]) {
      vibrate(250); Sound.buzzer(); setWrong({ got: f, want: seq[pos] }); setStage('over');
      finish(len - 1 >= start ? len - 1 : 0);
      return;
    }
    vibrate(15);
    if (pos + 1 === len) {
      setStage('good'); Sound.reveal();
      if (len >= seq.length) { finish(len); return; }
      setTimeout(() => { setLen(len + 1); setStage('show'); }, 900);
    } else setPos(pos + 1);
  };

  if (stage === 'count') return <Countdown text="Merkt euch die Flaggen!" onDone={() => setStage('show')} />;
  return (
    <div className="max-w-md mx-auto text-center select-none space-y-5" style={{ touchAction: 'manipulation' }}>
      <div className="flex justify-between items-center text-sm font-black tracking-widest text-slate-400">
        <span>🚩 {len} FLAGGEN</span>
        <span>{stage === 'show' ? 'GUT AUFPASSEN …' : stage === 'input' ? 'JETZT IHR!' : ''}</span>
      </div>
      <div className="h-48 flex items-center justify-center rounded-3xl bg-[#14284B]">
        {stage === 'show' && showIdx >= 0 && <div className="w-56 h-36 rounded-lg overflow-hidden shadow-2xl" style={{ animation: 'qkFlag .25s ease-out' }}>{flags[seq[showIdx]].svg}</div>}
        {stage === 'show' && showIdx < 0 && <div className="text-[#F4E9D4]/40 text-5xl">⚓</div>}
        {stage === 'input' && <div className="text-[#F4E9D4] text-2xl font-bold">Flagge {pos + 1} von {len}</div>}
        {stage === 'good' && <div className="text-emerald-400 text-4xl font-black">✓ Richtig!</div>}
        {stage === 'over' && wrong && (
          <div className="text-[#F4E9D4] space-y-2">
            <div className="text-2xl font-black text-[#F2C230]">Daneben!</div>
            <div className="flex items-center justify-center gap-3 text-sm">Richtig war <span className="inline-block w-14 h-9 rounded overflow-hidden">{flags[wrong.want].svg}</span></div>
          </div>
        )}
      </div>
      <div className="flex justify-center gap-1.5">
        {Array.from({ length: len }).map((_, i) => <span key={i} className={`w-3 h-3 rounded-full ${stage === 'input' && i < pos ? 'bg-emerald-500' : stage === 'show' && i <= showIdx ? 'bg-[#D4A12A]' : 'bg-[#E6D6B8]'}`} />)}
      </div>
      <div className={`grid grid-cols-4 gap-3 ${stage === 'input' ? '' : 'opacity-40 pointer-events-none'}`}>
        {flags.map((f, i) => (
          <button key={f.key} onPointerDown={(e) => { e.preventDefault(); tap(i); }} aria-label={`Flagge ${f.name}`}
            className="aspect-[3/2] rounded-xl overflow-hidden border-4 border-white shadow-md active:scale-90 transition-transform">{f.svg}</button>
        ))}
      </div>
      <style>{`@keyframes qkFlag { from { transform: scale(.6) rotate(-6deg); opacity: 0; } to { transform: none; opacity: 1; } }`}</style>
    </div>
  );
}

// ================= HAU DEN HERING =================
// Vorab festgelegter Zeitplan (gleich für alle Teams): wann welcher Hering/welche Krabbe wo auftaucht.
export const makeHeringPlan = (seed, seconds) => {
  const rnd = makeRng(seed);
  const total = seconds * 1000, plan = [], busyUntil = Array(9).fill(0);
  let t = 700;
  while (t < total - 400) {
    const p = t / total; // Fortschritt 0..1 – es wird schneller
    const stay = Math.round(1150 - 500 * p);
    const free = busyUntil.map((b, i) => (b <= t ? i : -1)).filter(i => i >= 0);
    if (free.length) {
      const hole = free[Math.floor(rnd() * free.length)];
      const crab = rnd() < 0.16 + 0.06 * p;
      plan.push({ id: plan.length, hole, at: t, until: t + stay, crab });
      busyUntil[hole] = t + stay + 150;
    }
    t += Math.round(720 - 380 * p + rnd() * 220);
  }
  return plan;
};

export function HeringGame({ q, seed, onFinish }) {
  const seconds = Math.min(60, Math.max(15, Number(q?.heringSeconds) || 30));
  const plan = useMemo(() => makeHeringPlan(seed, seconds), [seed, seconds]);
  const [started, setStarted] = useState(false);
  const [now, setNow] = useState(0);
  const [score, setScore] = useState(0);
  const [hit, setHit] = useState({}); // id -> 'fish' | 'crab'
  const t0 = useRef(0), raf = useRef(0), done = useRef(false), scoreRef = useRef(0), tally = useRef({ fish: 0, crabs: 0 });

  useEffect(() => {
    if (!started) return;
    t0.current = performance.now();
    const tick = () => {
      const t = performance.now() - t0.current;
      setNow(t);
      if (t >= seconds * 1000) {
        if (!done.current) { done.current = true; Sound.timeUp(); setTimeout(() => onFinish(Math.max(0, scoreRef.current), { ...tally.current }), 1600); }
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [started]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!started) return <Countdown text="Haut die Heringe – nicht die Krabben!" onDone={() => setStarted(true)} />;
  const over = now >= seconds * 1000;
  const active = over ? [] : plan.filter(e => e.at <= now && now < e.until + (hit[e.id] ? 250 : 0));
  const whack = (e) => {
    if (hit[e.id] || over) return;
    const crab = e.crab;
    setHit(h => ({ ...h, [e.id]: crab ? 'crab' : 'fish' }));
    scoreRef.current += crab ? -2 : 1;
    tally.current = crab ? { ...tally.current, crabs: tally.current.crabs + 1 } : { ...tally.current, fish: tally.current.fish + 1 };
    setScore(scoreRef.current);
    if (crab) { vibrate(200); Sound.buzzer(); } else { vibrate(20); Sound.pop(); }
  };
  const left = Math.max(0, seconds - now / 1000);

  return (
    <div className="max-w-md mx-auto select-none space-y-4" style={{ touchAction: 'manipulation' }}>
      <div className="flex justify-between items-end">
        <div><div className="text-xs font-black tracking-widest text-slate-400">PUNKTE</div><div className="text-5xl font-black text-[#14284B] font-mono">{Math.max(0, score)}</div><div className="text-xs font-bold text-slate-400">🐟 {tally.current.fish} · 🦀 {tally.current.crabs}</div></div>
        <div className="text-right"><div className="text-xs font-black tracking-widest text-slate-400">ZEIT</div><div className={`text-5xl font-mono ${left < 5 ? 'text-[#D93A2B]' : 'text-[#14284B]'}`}>{Math.ceil(left)}</div></div>
      </div>
      <div className="h-2 rounded-full bg-[#E6D6B8] overflow-hidden"><div className="h-full bg-[#D4A12A]" style={{ width: `${(left / seconds) * 100}%` }} /></div>
      <div className="grid grid-cols-3 gap-3 p-3 rounded-3xl" style={{ background: 'linear-gradient(180deg,#2B5B94,#14284B)' }}>
        {Array.from({ length: 9 }).map((_, hole) => {
          const e = active.find(x => x.hole === hole);
          const h = e && hit[e.id];
          return (
            <button key={hole} onPointerDown={(ev) => { ev.preventDefault(); if (e) whack(e); }} aria-label={`Loch ${hole + 1}`}
              className="relative aspect-square rounded-full overflow-hidden" style={{ background: 'radial-gradient(circle at 50% 40%, #0E1D38 55%, #1E3A66 56%, #2B5B94 70%)', WebkitTapHighlightColor: 'transparent' }}>
              {e && (
                <span className="absolute inset-0 flex items-center justify-center text-6xl" style={{ animation: h ? 'qkHit .25s ease-out forwards' : 'qkPop .15s ease-out' }}>
                  {h === 'fish' ? '💥' : h === 'crab' ? '❌' : e.crab ? '🦀' : '🐟'}
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 h-1/4 opacity-60" style={{ background: 'repeating-linear-gradient(90deg,#5B8FD0 0 10px,#3E73B5 10px 20px)' }} />
            </button>
          );
        })}
      </div>
      {over && (
        <div className="text-center text-[#14284B] bg-[#FFFBF3] border border-[#E6D6B8] rounded-2xl p-4">
          <div className="text-xl font-black mb-1">⏱️ Zeit um!</div>
          <div className="text-lg">🐟 {tally.current.fish} Heringe · 🦀 {tally.current.crabs} Krabben{tally.current.crabs ? ` (−${tally.current.crabs * 2})` : ''}</div>
          <div className="text-3xl font-black mt-1">= {Math.max(0, score)} Punkte</div>
        </div>
      )}
      <style>{`@keyframes qkPop { from { transform: translateY(60%) scale(.6); } to { transform: none; } } @keyframes qkHit { to { transform: scale(1.4); opacity: 0; } }`}</style>
    </div>
  );
}

// ================= MÖWENFLUG =================
const W_ = 360, H_ = 540, GROUND = 480;
export const makeSeagullCourse = (seed, count = 400) => {
  const rnd = makeRng(seed); const out = [];
  for (let i = 0; i < count; i++) {
    const gap = Math.max(128, 175 - i * 2.2);
    const center = 110 + gap / 2 + rnd() * (GROUND - 220 - gap);
    out.push({ x: 460 + i * 215, gapTop: center - gap / 2, gapBottom: center + gap / 2 });
  }
  return out;
};

export function SeagullGame({ seed, onFinish, demo = false }) {
  const canvas = useRef(null);
  const course = useMemo(() => makeSeagullCourse(seed), [seed]);
  const [score, setScore] = useState(0);
  const [state, setState] = useState('wait'); // wait | fly | crash
  const sim = useRef(null);

  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = W_ * dpr; c.height = H_ * dpr;
    const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    const s = sim.current = { y: 240, vy: 0, scroll: 0, passed: 0, t: 0, state: 'wait', crashAt: 0, flapAt: -1 };
    let last = performance.now(), acc = 0, raf, ended = false;
    const DT = 1 / 120, R = 14, GX = 95;
    const speed = () => 150 + Math.min(110, s.passed * 4);

    // Demo: fliegt von selbst ein paar Dalben weit, landet absichtlich im Wasser und startet neu
    const resetDemo = () => { course.forEach(p => { p.done = false; }); Object.assign(s, { y: 240, vy: 0, scroll: 0, passed: 0, t: 0, state: 'wait', crashAt: 0, flapAt: -1 }); setScore(0); setState('wait'); };
    const autopilot = () => {
      if (s.passed >= 5) return; // dann absichtlich abstürzen
      const next = course.find(p => p.x - s.scroll + 56 > GX - R);
      if (!next) return;
      const target = (next.gapTop + next.gapBottom) / 2 + 16;
      if (s.y > target && s.vy > -40) { s.vy = -430; s.flapAt = s.t; }
    };
    const step = () => {
      s.t += DT;
      if (demo) {
        if (s.state === 'wait' && s.t > 1.4) { s.state = 'fly'; setState('fly'); s.vy = -430; s.flapAt = s.t; }
        if (s.state === 'crash' && s.t - s.crashAt > 2.2) { resetDemo(); return; }
        if (s.state === 'fly') autopilot();
      }
      if (s.state === 'wait') { s.y = 240 + Math.sin(s.t * 3) * 10; return; }
      s.vy = Math.min(560, s.vy + 1500 * DT);
      s.y += s.vy * DT;
      if (s.state !== 'fly') return;
      s.scroll += speed() * DT;
      if (s.y < R) { s.y = R; s.vy = 0; }
      // Hindernisse
      for (const p of course) {
        const px = p.x - s.scroll;
        if (px > GX + 60) break;
        if (px + 56 < GX - R) { if (!p.done) { p.done = true; s.passed += 1; setScore(s.passed); if (!demo) Sound.tick(); } continue; }
        const inX = GX + R > px && GX - R < px + 56;
        if (inX && (s.y - R < p.gapTop || s.y + R > p.gapBottom)) { crash(); return; }
      }
      if (s.y + R >= GROUND) { s.y = GROUND - R; crash(); }
    };
    const crash = () => {
      if (s.state !== 'fly') return;
      s.state = 'crash'; s.crashAt = s.t; setState('crash');
      if (demo) return;
      vibrate(300); Sound.buzzer();
      if (!ended) { ended = true; setTimeout(() => onFinish(s.passed), 1300); }
    };

    const drawGull = (x, y, t, flap) => {
      ctx.save(); ctx.translate(x, y); ctx.scale(1.2, 1.2); ctx.rotate(Math.max(-0.5, Math.min(0.9, s.vy / 700)));
      const wing = Math.sin(t * (flap ? 26 : 10)) * 0.9;
      ctx.fillStyle = '#9AA7B5';
      ctx.beginPath(); ctx.moveTo(-4, -2); ctx.quadraticCurveTo(-14, -18 * wing - 4, -26, -14 * wing); ctx.lineTo(-6, 4); ctx.fill();
      ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#14284B'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(0, 0, 17, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(12, -6, 8, 7, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#F2A230'; ctx.beginPath(); ctx.moveTo(18, -6); ctx.lineTo(28, -3); ctx.lineTo(18, -2); ctx.fill();
      ctx.fillStyle = '#14284B'; ctx.beginPath(); ctx.arc(14, -8, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6E7C8C'; ctx.beginPath(); ctx.moveTo(-15, -2); ctx.lineTo(-24, 0); ctx.lineTo(-15, 4); ctx.fill();
      ctx.restore();
    };
    const drawPole = (x, top, h, fromTop) => {
      const grd = ctx.createLinearGradient(x, 0, x + 56, 0);
      grd.addColorStop(0, '#6B4423'); grd.addColorStop(0.5, '#9C6B3F'); grd.addColorStop(1, '#5A381C');
      ctx.fillStyle = grd; ctx.fillRect(x, top, 56, h);
      ctx.fillStyle = '#D93A2B';
      for (let yy = fromTop ? top + h - 22 : top + 8; fromTop ? yy > top : yy < top + h; yy += fromTop ? -60 : 60) ctx.fillRect(x, yy, 56, 10);
      ctx.fillStyle = '#3B2412'; ctx.fillRect(x - 4, fromTop ? top + h - 8 : top, 64, 8);
    };
    const draw = () => {
      const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
      sky.addColorStop(0, '#9FD3F2'); sky.addColorStop(1, '#E8F4FB');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W_, H_);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 4; i++) { const cx = ((i * 140 - s.scroll * 0.2) % 560 + 560) % 560 - 100; ctx.beginPath(); ctx.ellipse(cx, 70 + i * 35, 38, 13, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#B8C7D4'; // Skyline
      for (let i = 0; i < 12; i++) { const bx = ((i * 50 - s.scroll * 0.35) % 600 + 600) % 600 - 60; ctx.fillRect(bx, GROUND - 40 - (i * 37 % 50), 34, 60); }
      for (const p of course) {
        const px = p.x - s.scroll;
        if (px > W_ + 10) break;
        if (px < -70) continue;
        drawPole(px, 0, p.gapTop, true);
        drawPole(px, p.gapBottom, GROUND - p.gapBottom, false);
      }
      ctx.fillStyle = '#2B5B94'; ctx.fillRect(0, GROUND, W_, H_ - GROUND);
      ctx.fillStyle = '#3E73B5';
      for (let i = 0; i < 14; i++) { const wx = ((i * 30 - s.scroll) % 420 + 420) % 420 - 30; ctx.beginPath(); ctx.arc(wx, GROUND + 4, 14, Math.PI, 0); ctx.fill(); }
      drawGull(95, s.y, s.t, s.t - s.flapAt < 0.18);
      if (demo && s.state === 'fly' && s.t - s.flapAt < 0.22) { ctx.font = '44px serif'; ctx.textAlign = 'center'; ctx.fillText('👆', W_ - 60, H_ - 90); }
      if (s.state === 'crash') { ctx.fillStyle = 'rgba(20,40,75,0.35)'; ctx.fillRect(0, 0, W_, H_); }
    };
    const loop = (now) => {
      acc += Math.min(0.1, (now - last) / 1000); last = now;
      while (acc >= DT) { step(); acc -= DT; }
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [course]); // eslint-disable-line react-hooks/exhaustive-deps

  const flap = (e) => {
    if (e) e.preventDefault();
    if (demo) return;
    const s = sim.current; if (!s || s.state === 'crash') return;
    if (s.state === 'wait') { s.state = 'fly'; setState('fly'); }
    s.vy = -430; s.flapAt = s.t;
  };
  useEffect(() => {
    if (demo) return undefined; // auf dem Beamer steuert die Leertaste das Quiz
    const onKey = (e) => { if (e.key === ' ' || e.key === 'ArrowUp') flap(e); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="max-w-md mx-auto select-none space-y-3" style={{ touchAction: 'manipulation' }}>
      <div className="relative rounded-3xl overflow-hidden shadow-xl border-4 border-[#14284B]">
        <canvas ref={canvas} onPointerDown={flap} style={{ width: '100%', aspectRatio: `${W_} / ${H_}`, display: 'block', touchAction: 'none' }} />
        <div className="absolute top-3 inset-x-0 text-center pointer-events-none">
          <span className="text-5xl font-black text-white" style={{ textShadow: '0 3px 0 #14284B' }}>{score}</span>
        </div>
        {state === 'wait' && <div className="absolute inset-x-0 bottom-24 text-center pointer-events-none"><span className="bg-[#14284B]/85 text-[#F4E9D4] px-5 py-3 rounded-2xl font-bold text-xl">👆 {demo ? 'Tippen = flattern' : 'Tippen zum Losfliegen!'}</span></div>}
        {state === 'crash' && <div className="absolute inset-0 flex items-center justify-center pointer-events-none"><span className="bg-[#FFFBF3] text-[#14284B] px-6 py-4 rounded-2xl font-black text-3xl shadow-xl">Platsch! 🌊 {score}</span></div>}
      </div>
      {!demo && <p className="text-center text-xs text-slate-400">Tippt irgendwo ins Bild, damit die Möwe flattert.</p>}
    </div>
  );
}
