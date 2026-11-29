import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { Boat, LifeRingTimer, TeamAvatar } from './ui';
import { fmtPts, getTeamId, getTeamStyle, vibrate } from '../lib/helpers';
import { Sound } from '../lib/sound';

// --- RUDER-REGATTA ---
// Ablauf: Bereit → Host drückt Start → 3-2-1 → Rennen (X Sekunden) → Ergebnis (3/2/1 Teampunkte)
// Modus "rhythm": im Takt tippen; Modus "speed": so schnell wie möglich tippen.
// Pro Team zählt der Durchschnitt aller Ruderer – große Teams haben keinen Vorteil.

export const REGATTA_COUNTDOWN_MS = 3000;
export const REGATTA_POINTS = [3, 2, 1];

export const getRegattaSeconds = (q) => Math.min(60, Math.max(10, Number(q?.regattaSeconds) || 20));

// Takt: startet gemütlich (750 ms) und wird zum Ende schneller (480 ms)
export const buildBeats = (seconds) => {
  const beats = [];
  const dur = seconds * 1000;
  let t = 400;
  while (t < dur) {
    beats.push(t);
    t += 750 - 270 * (t / dur);
  }
  return beats;
};

// Ziel für "voll über die Ziellinie" – damit die Boote auf dem Beamer sinnvoll fahren
export const getRegattaTarget = (q) => {
  const seconds = getRegattaSeconds(q);
  return q?.regattaMode === 'speed' ? seconds * 7 : buildBeats(seconds).length * 0.92;
};

// Stand pro Team: Durchschnitt der Ruderschläge aller Mitglieder
export const getRegattaTeams = (room, players) => {
  const raceId = room.regattaRaceId;
  const teams = {};
  (players || []).forEach(p => {
    const id = getTeamId(p);
    if (!teams[id]) teams[id] = { name: id, members: 0, strokes: 0, rowers: [], style: getTeamStyle(id, players) };
    teams[id].members += 1;
    const s = p.regatta && p.regatta.raceId === raceId ? Number(p.regatta.strokes) || 0 : 0;
    teams[id].strokes += s;
    teams[id].rowers.push({ name: p.name, strokes: Math.floor(s), perfect: p.regatta && p.regatta.raceId === raceId ? p.regatta.perfect || 0 : 0 });
  });
  return Object.values(teams).map(t => ({ ...t, avg: t.members ? t.strokes / t.members : 0 }));
};

export const computeRegattaResults = (room, players) => {
  const teams = getRegattaTeams(room, players).sort((a, b) => b.avg - a.avg);
  return teams.map(t => {
    const place = teams.filter(x => x.avg > t.avg + 1e-9).length + 1; // Gleichstand = gleicher Platz
    return { name: t.name, avg: Math.round(t.avg * 10) / 10, place, points: t.avg > 0 ? (REGATTA_POINTS[place - 1] || 0) : 0, rowers: t.rowers.sort((a, b) => b.strokes - a.strokes) };
  });
};

// Lokale Uhr ab dem Moment, in dem dieses Gerät den Start sieht
const useRaceClock = (raceId, seconds) => {
  const [now, setNow] = useState(0);
  const startRef = useRef(null);
  useEffect(() => {
    if (!raceId) { startRef.current = null; setNow(0); return; }
    startRef.current = Date.now();
    let raf;
    const tick = () => { setNow(Date.now() - startRef.current); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [raceId]);
  const elapsed = now - REGATTA_COUNTDOWN_MS;           // < 0 = Countdown
  const countdown = elapsed < 0 ? Math.ceil(-elapsed / 1000) : 0;
  const running = raceId && elapsed >= 0 && elapsed < seconds * 1000;
  const over = raceId && elapsed >= seconds * 1000;
  return { elapsed, countdown, running, over, startRef };
};

const Countdown = ({ value, dark = true }) => (
  <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
    <div key={value} className="font-mono text-[11rem] leading-none" style={{ color: dark ? '#D4A12A' : '#14284B', animation: 'qkPop .9s ease-out both', textShadow: '0 10px 30px rgba(0,0,0,0.35)' }}>{value}</div>
    <style>{`@keyframes qkPop { from { transform: scale(1.6); opacity: 0; } 30% { opacity: 1; } to { transform: scale(1); opacity: 1; } }`}</style>
  </div>
);

// --- Bahnen mit Booten (Beamer) ---
export const RaceLanes = ({ teams, target }) => {
  // Bahnen füllen immer eine Mindesthöhe – auch bei nur 1–2 Teams ist genug "Wasser" für Countdown & Zielfoto da
  const n = Math.max(1, teams.length);
  const lane = Math.min(140, Math.max(n > 8 ? 60 : n > 5 ? 80 : 100, Math.floor(380 / n)));
  return (
    <div className="relative rounded-3xl overflow-hidden border-4 border-[#14284B]" style={{ minHeight: 380, background: '#3F86C2' }}>
      {teams.map((t, i) => {
        const pos = Math.min(1, (t.avg || 0) / Math.max(1, target)) * 100;
        return (
          <div key={t.name} className="flex items-stretch" style={{ height: lane, background: i % 2 ? '#4A90C8' : '#3F86C2', borderBottom: '2px dashed rgba(255,255,255,0.35)' }}>
            <div className="flex items-center gap-3 px-4 flex-shrink-0" style={{ width: 280, background: '#14284B', color: '#F4E9D4' }}>
              <TeamAvatar style={t.style} size={lane < 80 ? 'sm' : 'md'} />
              <b className="text-lg leading-tight truncate">{t.name}</b>
            </div>
            <div className="relative flex-1" style={{ marginRight: 90 }}>
              <div className="absolute top-1/2" style={{ left: `calc(${pos}% - ${pos / 100 * 96}px)`, transform: `translateY(-55%) scale(${lane < 80 ? 0.7 : 1})`, transition: 'left 0.6s linear' }}>
                <Boat color={t.style ? t.style.color : '#D4A12A'} />
              </div>
            </div>
          </div>
        );
      })}
      <div className="absolute right-0 top-0 bottom-0 flex items-end justify-center pb-3" style={{ width: 90, background: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.22) 0 12px, rgba(20,40,75,0.22) 12px 24px)' }}>
        <span className="text-[11px] font-black tracking-widest text-white bg-[#14284B] px-2 py-1 rounded">ZIEL</span>
      </div>
    </div>
  );
};

// --- BEAMER / HOST ---
export function RegattaHostView({ room, q, players, isBeamer, soundOn, onNext, isLastQuestion, footer }) {
  const seconds = getRegattaSeconds(q);
  const idx = room.currentQuestionIndex;
  const result = room.regattaHistory?.[idx] || null;
  const phase = result ? 'done' : room.regattaPhase === 'race' ? 'race' : 'ready';
  const clock = useRaceClock(phase === 'race' ? room.regattaRaceId : null, seconds);
  const target = getRegattaTarget(q);
  const teams = useMemo(() => getRegattaTeams(room, players), [room, players]);
  const finishing = useRef(false);
  // immer den neuesten Stand griffbereit – der Auswerte-Timer läuft sonst mit dem Stand vom Rennstart
  const latest = useRef({ room, players });
  latest.current = { room, players };

  // Sound auf dem Beamer
  const lastCount = useRef(null);
  useEffect(() => {
    if (!soundOn || phase !== 'race') return;
    if (clock.countdown && clock.countdown !== lastCount.current) { lastCount.current = clock.countdown; Sound.tick(); }
    if (!clock.countdown && lastCount.current) { lastCount.current = 0; Sound.reveal(); }
  }, [clock.countdown, phase, soundOn]);
  useEffect(() => { if (soundOn && phase === 'done') Sound.fanfare(true); }, [phase]);

  const start = () => updateDoc(doc(db, 'rooms', room.id), { regattaPhase: 'race', regattaRaceId: `${idx}-${Date.now()}` });
  const finish = async () => {
    const { room: r, players: ps } = latest.current;
    if (finishing.current || r.regattaHistory?.[idx]) return;
    finishing.current = true;
    const res = computeRegattaResults(r, ps);
    const teamScores = { ...(r.teamScores || {}) };
    res.forEach(r => { if (r.points) teamScores[r.name] = (teamScores[r.name] || 0) + r.points; });
    await updateDoc(doc(db, 'rooms', room.id), { teamScores, [`regattaHistory.${idx}`]: res, regattaPhase: 'done' });
  };

  // Kein automatisches Auswerten: Nach dem Rennen kurz durchatmen, dann zeigst DU das Ergebnis (Knopf, Klicker oder Enter)
  useEffect(() => { finishing.current = false; }, [room.regattaRaceId]);
  useEffect(() => {
    if (isBeamer || phase !== 'race' || !clock.over) return;
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (e.repeat || tag === 'input' || tag === 'textarea') return;
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); finish(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isBeamer, phase, clock.over]);

  const sorted = result ? [...teams].sort((a, b) => (result.find(r => r.name === a.name)?.place || 99) - (result.find(r => r.name === b.name)?.place || 99)) : teams;
  const left = Math.max(0, Math.ceil(seconds - Math.max(0, clock.elapsed) / 1000));

  return (
    <div className="max-w-6xl mx-auto py-6 space-y-6 relative">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="inline-flex bg-[#14284B] text-[#F4E9D4] rounded-full px-5 py-2 text-sm font-black tracking-[0.15em]">🚣 RUDER-REGATTA · {q.regattaMode === 'speed' ? 'SO SCHNELL IHR KÖNNT' : 'IM TAKT RUDERN'}</div>
          <h2 className="text-6xl mt-3">{q.q || 'Ruder-Regatta'}</h2>
        </div>
        {phase === 'race' && <LifeRingTimer timeLeft={clock.countdown ? seconds : left} total={seconds} size={110} />}
      </div>

      {phase === 'ready' && (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl p-6 text-xl text-[#14284B] font-semibold">
          {q.regattaMode === 'speed'
            ? '📱 Tippt so schnell ihr könnt auf euer Handy – jeder Tipp ist ein Ruderschlag!'
            : '📱 Tippt im Takt des pulsierenden Rings – nur saubere Schläge bringen euch voran. Hämmern bremst!'}
          <span className="block text-base text-slate-500 mt-2">{seconds} Sekunden · Pro Team zählt der Durchschnitt aller Ruderer · Platz 1–3: 3, 2 und 1 Punkt</span>
        </div>
      )}

      <div className="relative">
        <RaceLanes teams={sorted} target={result ? Math.max(1, ...result.map(r => r.avg)) * 1.05 : target} />
        {phase === 'race' && clock.countdown > 0 && <Countdown value={clock.countdown} />}
        {phase === 'race' && clock.over && (
          <div className="absolute inset-0 z-20 rounded-3xl flex flex-col items-center justify-center text-center px-6 gap-3" style={{ background: 'rgba(20,40,75,0.9)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}>
            <div className="text-6xl leading-none">🏁</div>
            <div className="text-5xl leading-tight text-[#F4E9D4]" style={{ fontFamily: "'DM Serif Display', serif" }}>Alle Boote im Ziel!</div>
            <div className="text-xl text-[#D4A12A] font-bold">📸 Das Zielfoto wird ausgewertet …</div>
          </div>
        )}
      </div>

      {phase === 'done' && result && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {result.map(r => (
            <div key={r.name} className={`bg-[#FFFBF3] border-2 rounded-2xl p-4 ${r.points > 0 ? 'border-[#D4A12A]' : 'border-[#E6D6B8]'}`}>
              <div className="flex items-center gap-4">
                <span className="text-4xl w-12">{r.points > 0 ? ['🥇', '🥈', '🥉'][r.place - 1] : `${r.place}.`}</span>
                <TeamAvatar style={getTeamStyle(r.name, players)} size="md" />
                <span className="flex-1 font-bold text-[#14284B] text-lg truncate">{r.name}</span>
                <span className="font-mono text-3xl text-[#D4A12A]">{r.points > 0 ? `+${r.points}` : ''}</span>
              </div>
              {(r.rowers || []).length > 0 && (
                <div className="mt-3 pt-3 border-t border-[#EFE3CC] space-y-1 text-sm text-[#14284B]">
                  {(r.rowers || []).map(w => (
                    <div key={w.name} className="flex justify-between"><span>🚣 {w.name}</span><span className="font-bold">{w.strokes} Schläge{q.regattaMode !== 'speed' && w.perfect ? ` · ${w.perfect} im Takt` : ''}</span></div>
                  ))}
                  {(r.rowers || []).length > 1 && <div className="flex justify-between text-slate-400"><span>Team-Schnitt</span><span>{fmtPts(r.avg)}</span></div>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!isBeamer && (
        <div className="flex gap-4">
          {phase === 'ready' && <button onClick={start} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">🚣 Start!</button>}
          {phase === 'race' && clock.over && <button onClick={finish} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">🏁 Ergebnis zeigen</button>}
          {phase === 'done' && <button onClick={onNext} className="flex-1 bg-emerald-500 text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">{isLastQuestion ? 'Zur Siegerehrung' : 'Weiter'}</button>}
        </div>
      )}
      {footer}
    </div>
  );
}

// --- HANDY ---
export function RegattaPlayerView({ room, q, player, players }) {
  const seconds = getRegattaSeconds(q);
  const idx = room.currentQuestionIndex;
  const result = room.regattaHistory?.[idx] || null;
  const phase = result ? 'done' : room.regattaPhase === 'race' ? 'race' : 'ready';
  const raceId = phase === 'race' ? room.regattaRaceId : null;
  const clock = useRaceClock(raceId, seconds);
  const rhythm = q.regattaMode !== 'speed';
  const beats = useMemo(() => buildBeats(seconds), [seconds]);

  const stats = useRef({ strokes: 0, perfect: 0, taps: 0, used: new Set(), streak: 0 });
  const [view, setView] = useState({ strokes: 0, streak: 0, feedback: '' });
  const lastWrite = useRef(0);
  const pending = useRef(false);

  useEffect(() => { stats.current = { strokes: 0, perfect: 0, taps: 0, used: new Set(), streak: 0 }; setView({ strokes: 0, streak: 0, feedback: '' }); }, [raceId]);

  const write = (force = false) => {
    if (!player || !raceId) return;
    const now = Date.now();
    if (!force && now - lastWrite.current < 400) { pending.current = true; return; }
    lastWrite.current = now; pending.current = false;
    const s = stats.current;
    updateDoc(doc(db, 'players', player.id), { regatta: { raceId, strokes: Math.round(s.strokes * 100) / 100, perfect: s.perfect, taps: s.taps } }).catch(() => {});
  };
  // gebündelt senden + letzter Stand am Ende
  useEffect(() => {
    if (!raceId) return;
    const id = setInterval(() => { if (pending.current) write(true); }, 450);
    return () => clearInterval(id);
  }, [raceId]);
  useEffect(() => { if (clock.over) write(true); }, [clock.over]);

  const activePointers = useRef(0);
  const lastTapAt = useRef(0);
  const release = () => { activePointers.current = Math.max(0, activePointers.current - 1); };
  const tap = (e) => {
    e.preventDefault();
    // Nur ein Finger zählt: weitere gleichzeitig aufgelegte Finger werden ignoriert
    activePointers.current += 1;
    if (activePointers.current > 1 || e.isPrimary === false) return;
    if (!clock.running) return;
    // Sicherheitsbremse: höchstens ~14 Schläge pro Sekunde
    const nowTs = Date.now();
    if (nowTs - lastTapAt.current < 70) return;
    lastTapAt.current = nowTs;
    const s = stats.current;
    s.taps += 1;
    let feedback = '';
    if (!rhythm) {
      s.strokes += 1;
    } else {
      // nächsten Taktschlag finden
      const t = clock.elapsed;
      let bi = 0;
      while (bi < beats.length - 1 && Math.abs(beats[bi + 1] - t) < Math.abs(beats[bi] - t)) bi++;
      const period = bi > 0 ? beats[bi] - beats[bi - 1] : (beats[1] || 750) - beats[0];
      const win = Math.min(150, period * 0.28);
      if (Math.abs(beats[bi] - t) <= win && !s.used.has(bi)) {
        s.used.add(bi); s.strokes += 1; s.perfect += 1; s.streak += 1;
        feedback = s.streak >= 5 ? `🔥 ${s.streak}er-Serie!` : 'Sauberer Schlag!';
        vibrate(15);
      } else {
        s.strokes += 0.1; s.streak = 0;
        feedback = 'Aus dem Takt!';
      }
    }
    setView({ strokes: s.strokes, streak: s.streak, feedback });
    write();
  };

  // Takt-Ring: schrumpft auf den Zielkreis, genau im Takt ist er deckungsgleich
  // Takt-Ring: ein Ring schrumpft auf den goldenen Zielkreis – genau beim Treffen ist der Taktschlag
  let ringScale = 1;
  let onBeat = false;
  if (rhythm && clock.running) {
    const t = clock.elapsed;
    let ni = beats.findIndex(b => b >= t);
    if (ni === -1) ni = beats.length - 1;
    const next = beats[ni];
    const prev = ni > 0 ? beats[ni - 1] : next - (beats[1] - beats[0] || 750);
    const span = Math.max(1, next - prev);
    const frac = Math.min(1, Math.max(0, (t - prev) / span));
    ringScale = 1.75 - 0.75 * frac;            // von groß (außen) auf 1 (= Zielkreis)
    onBeat = frac > 0.86 || (t - prev) < span * 0.1;
  }

  if (phase === 'done') {
    const myTeam = getTeamId(player);
    const mine = result.find(r => r.name === myTeam);
    return (
      <div className="text-center py-12 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto px-6">
        <div className="text-6xl mb-4">{mine && mine.place <= 3 && mine.points ? ['🥇', '🥈', '🥉'][mine.place - 1] : '🚣'}</div>
        <h2 className="text-3xl mb-2">{mine ? `Platz ${mine.place}!` : 'Regatta beendet'}</h2>
        {mine && <p className="text-slate-500 text-lg">{mine.points ? `+${mine.points} Punkte für ${myTeam}` : 'Diesmal ohne Punkte – nächstes Mal!'}</p>}
        {(() => { const me = mine && (mine.rowers || []).find(w => w.name === player.name); return me ? <p className="text-[#B98A1C] font-bold text-xl mt-3">🚣 Du hast {me.strokes} Schläge gerudert{q.regattaMode !== 'speed' && me.perfect ? ` (${me.perfect} im Takt)` : ''}</p> : null; })()}
      </div>
    );
  }

  if (phase === 'ready') {
    return (
      <div className="text-center py-12 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto px-6">
        <div className="text-6xl mb-4">🚣</div>
        <h2 className="text-3xl mb-3">Ruder-Regatta!</h2>
        <p className="text-slate-500 text-lg">{rhythm ? 'Tippe im Takt des pulsierenden Rings – genau dann, wenn er den Kreis berührt.' : 'Tippe so schnell du kannst – jeder Tipp ist ein Ruderschlag.'}</p>
        <p className="text-sm text-slate-400 mt-4">Gleich geht's los – Handy gut festhalten!</p>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto text-center select-none" style={{ touchAction: 'manipulation', WebkitUserSelect: 'none' }}>
      <div className="flex justify-between items-center mb-4 text-sm font-bold text-slate-500">
        <span>🚣 {Math.floor(view.strokes)} Schläge</span>
        <span>{clock.running ? `${Math.max(0, Math.ceil(seconds - clock.elapsed / 1000))} s` : clock.over ? 'Ziel!' : ''}</span>
      </div>
      {/* Feste Größe & reine Inline-Stile: funktioniert auch auf iPhone/Safari zuverlässig */}
      <div style={{ position: 'relative', width: 'min(86vw, 340px)', height: 'min(86vw, 340px)', margin: '0 auto' }}>
        <button onPointerDown={tap} onPointerUp={release} onPointerCancel={release} onPointerLeave={release} disabled={!clock.running} aria-label="Rudern"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: '50%', border: 'none', padding: 0, cursor: 'pointer',
            background: onBeat ? '#1F3D6E' : '#14284B', boxShadow: '0 10px 0 #0E1D38', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent', transition: 'background 0.08s' }} />
        {rhythm && clock.running && (
          <>
            {/* Zielkreis */}
            <div style={{ position: 'absolute', left: '50%', top: '50%', width: '56%', height: '56%', transform: 'translate(-50%, -50%)', borderRadius: '50%',
              border: '10px solid #D4A12A', boxShadow: onBeat ? '0 0 30px 6px rgba(212,161,42,0.75)' : 'none', opacity: onBeat ? 1 : 0.55, pointerEvents: 'none', boxSizing: 'border-box' }} />
            {/* wandernder Ring */}
            <div style={{ position: 'absolute', left: '50%', top: '50%', width: '56%', height: '56%', transform: `translate(-50%, -50%) scale(${ringScale})`, borderRadius: '50%',
              border: '6px solid #F4E9D4', pointerEvents: 'none', boxSizing: 'border-box' }} />
          </>
        )}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
          fontFamily: "'DM Serif Display', serif", fontSize: clock.countdown > 0 ? 96 : 34, color: '#F4E9D4', letterSpacing: '0.06em' }}>
          {clock.countdown > 0 ? clock.countdown : clock.over ? 'Ziel!' : rhythm ? (onBeat ? 'JETZT!' : 'RUDERN') : 'RUDERN'}
        </div>
      </div>
      <div className="h-10 mt-6 text-xl font-bold" style={{ color: view.feedback === 'Aus dem Takt!' ? '#D93A2B' : '#B98A1C' }}>{clock.running ? view.feedback : clock.over ? 'Gleich kommt das Ergebnis …' : ''}</div>
    </div>
  );
}
