import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { QuizImage, TeamAvatar } from './ui';
import { getTeamId, getTeamStyle, isAnswerCorrect, vibrate } from '../lib/helpers';
import { Sound } from '../lib/sound';
import { getRiddleKind, isRiddlePlayable } from '../lib/puzzles';
import { GridPuzzle, SlidePuzzle } from './Puzzles';

// --- FLASCHENPOST: Escape-Quest in Stages ---
// Pro Stage mehrere Rätsel in freier Reihenfolge; erst wenn alle gelöst sind, öffnet sich die nächste Stage.
// Der Fortschritt gehört dem TEAM: mehrere Geräte eines Teams teilen ihn automatisch.

// Bonus für die schnellsten Teams, die alles gelöst haben – einstellbar, Standard: passend zur Teamanzahl
export const QUEST_BONUS_MODES = [
  { value: 'auto', label: 'Automatisch nach Teamanzahl', hint: 'bis 3 Teams: 1 · 4–6 Teams: 2/1 · ab 7 Teams: 3/2/1' },
  { value: '1', label: 'Nur das schnellste Team (1 Punkt)' },
  { value: '2', label: 'Die zwei schnellsten (2/1)' },
  { value: '3', label: 'Die drei schnellsten (3/2/1)' },
  { value: 'off', label: 'Kein Bonus' },
];
export const getQuestBonusMode = (q) => q?.questBonusMode || (q?.questBonus === false ? 'off' : 'auto');
export const getQuestBonus = (q, teamCount) => {
  const mode = getQuestBonusMode(q);
  if (mode === 'off') return [];
  const n = mode === 'auto' ? (teamCount <= 3 ? 1 : teamCount <= 6 ? 2 : 3) : Math.min(3, Math.max(1, parseInt(mode, 10) || 1));
  return Array.from({ length: n }, (_, i) => n - i); // z.B. [2, 1]
};
export const describeQuestBonus = (bonus) => bonus.length === 0 ? '' : bonus.length === 1 ? `${bonus[0]} Bonuspunkt für das schnellste Team` : `Bonus ${bonus.join('/')} für die ${bonus.length} schnellsten Teams`;

export const makeRiddle = () => ({ id: Math.random().toString(36).slice(2, 9), title: '', text: '', imgUrl: '', answers: '', hint: '', points: 2 });
export const makeStage = (n = 1) => ({ name: `Stage ${n}`, riddles: [makeRiddle(), makeRiddle()] });

export const getQuestStages = (q) => (q?.questStages || []).map((st, si) => ({
  name: (st.name || '').trim() || `Stage ${si + 1}`,
  riddles: (st.riddles || [])
    .filter(isRiddlePlayable)
    .map((r, ri) => ({ ...r, id: r.id || `${si}-${ri}`, title: (r.title || '').trim() || `Rätsel ${ri + 1}`, points: Number(r.points) > 0 ? Number(r.points) : 0 })),
})).filter(st => st.riddles.length > 0);

export const getQuestMs = (q) => Math.max(1, Number(q?.questMinutes) || 10) * 60 * 1000;
const hintMode = (q) => q?.questHintMode || 'time';
const hintSeconds = (q) => Math.max(5, Number(q?.questHintSeconds) || 30);
const hintPoints = (q) => Math.max(0, Number(q?.questHintPoints) || 1);

const fmtClock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// Fortschritt eines Teams aus den Daten aller Team-Geräte zusammenführen
export const getTeamQuestState = (room, players, teamId, q) => {
  const stages = getQuestStages(q);
  const solved = {};
  const hints = {};
  const wrong = {};      // falsche Versuche pro Rätsel (Ratebremse), über alle Team-Geräte summiert
  const guessLock = {};  // Sperre pro Rätsel bis …
  let penaltyUntil = 0, penaltyFor = null;
  (players || []).filter(p => getTeamId(p) === teamId && p.quest && p.quest.questId === room.questId).forEach(p => {
    Object.entries(p.quest.solved || {}).forEach(([id, ts]) => { if (!solved[id] || ts < solved[id]) solved[id] = ts; });
    Object.keys(p.quest.hints || {}).forEach(id => { hints[id] = true; });
    Object.entries(p.quest.wrong || {}).forEach(([id, n]) => { wrong[id] = (wrong[id] || 0) + n; });
    Object.entries(p.quest.guessLock || {}).forEach(([id, ts]) => { guessLock[id] = Math.max(guessLock[id] || 0, ts); });
    if ((p.quest.penaltyUntil || 0) > penaltyUntil) { penaltyUntil = p.quest.penaltyUntil; penaltyFor = p.quest.penaltyFor || null; }
  });
  const all = stages.flatMap(st => st.riddles);
  const solvedCount = all.filter(r => solved[r.id]).length;
  let stageIdx = stages.findIndex(st => st.riddles.some(r => !solved[r.id]));
  const done = all.length > 0 && stageIdx === -1;
  if (stageIdx === -1) stageIdx = stages.length;
  const finishedAt = done ? Math.max(...all.map(r => solved[r.id])) : null;
  return { stages, solved, hints, wrong, guessLock, penaltyUntil, penaltyFor, solvedCount, total: all.length, stageIdx, done, finishedAt };
};

export const computeQuestResults = (room, players, q) => {
  const teamIds = [...new Set((players || []).map(p => getTeamId(p)))];
  const rows = teamIds.map(id => {
    const st = getTeamQuestState(room, players, id, q);
    const all = st.stages.flatMap(s => s.riddles);
    const riddlePoints = all.filter(r => st.solved[r.id]).reduce((sum, r) => sum + r.points, 0);
    const hintCount = Object.keys(st.hints).length;
    const hintDeduction = hintMode(q) === 'points' ? hintCount * hintPoints(q) : 0;
    return { name: id, solved: st.solvedCount, total: st.total, riddlePoints, hintCount, hintDeduction, done: st.done, time: st.done ? st.finishedAt - room.questStartedAt : null };
  });
  // Bonus für die schnellsten Finisher (gleiche Zeit = gleicher Platz)
  const bonusTable = getQuestBonus(q, teamIds.length);
  const finishers = rows.filter(r => r.done).sort((a, b) => a.time - b.time);
  rows.forEach(r => {
    r.bonus = 0;
    if (r.done) {
      const place = finishers.filter(f => f.time < r.time).length;
      r.bonus = bonusTable[place] || 0;
    }
    r.points = Math.max(0, r.riddlePoints - r.hintDeduction + r.bonus);
  });
  rows.sort((a, b) => b.points - a.points || b.solved - a.solved || (a.time ?? Infinity) - (b.time ?? Infinity));
  rows.forEach(r => { r.place = 1 + rows.filter(o => o.points > r.points).length; });
  return rows;
};

const useNow = (active, interval = 500) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [active, interval]);
  return now;
};

// --- Seekarte für den Beamer ---
const SeaMap = ({ stages, teams }) => {
  const points = stages.length + 1; // Hafen + je Stage eine Insel (letzte = Schatz)
  const rowH = 40;
  const height = Math.max(260, 150 + teams.length * rowH);
  return (
    <div className="relative rounded-3xl overflow-hidden border-4 border-[#14284B]" style={{ height, background: '#3F86C2' }}>
      <div className="absolute left-0 right-0" style={{ top: 70, height: 0, borderTop: '4px dashed rgba(255,255,255,0.5)', marginLeft: '6%', marginRight: '6%' }} />
      {Array.from({ length: points }).map((_, i) => {
        const left = 6 + (88 * i) / Math.max(1, points - 1);
        const last = i === points - 1;
        return (
          <div key={i} className="absolute flex flex-col items-center" style={{ left: `${left}%`, top: 30, transform: 'translateX(-50%)' }}>
            <div className="w-20 h-20 rounded-full flex items-center justify-center text-4xl shadow-lg" style={{ background: i === 0 ? '#14284B' : '#F4E9D4', border: '4px solid #14284B' }}>
              {i === 0 ? '⚓' : last ? '💰' : '🏝️'}
            </div>
            <div className="mt-1 text-xs font-black tracking-wider text-white bg-[#14284B] px-2 py-0.5 rounded">{i === 0 ? 'START' : last ? 'SCHATZ' : stages[i - 1]?.name?.toUpperCase()}</div>
          </div>
        );
      })}
      {teams.map((t, i) => {
        // Position: fertige Stages + Anteil der aktuellen Stage
        const st = t.state;
        const cur = st.stages[st.stageIdx];
        const partial = cur ? cur.riddles.filter(r => st.solved[r.id]).length / cur.riddles.length : 0;
        const pos = st.done ? points - 1 : Math.min(points - 1, st.stageIdx + partial);
        const left = 6 + (88 * pos) / Math.max(1, points - 1);
        return (
          <div key={t.name} className="absolute flex items-center gap-2" style={{ left: `${left}%`, top: 140 + i * rowH, transform: 'translateX(-50%)', transition: 'left 1.2s ease-out' }}>
            <TeamAvatar style={t.style} size="sm" />
            <span className="text-xs font-bold text-white bg-[#14284B]/80 px-2 py-0.5 rounded whitespace-nowrap">{t.name} · {st.solvedCount}/{st.total}{st.done ? ' 🎉' : ''}</span>
          </div>
        );
      })}
    </div>
  );
};

// --- BEAMER / HOST ---
export function QuestHostView({ room, q, players, isBeamer, soundOn, onNext, isLastQuestion, footer }) {
  const idx = room.currentQuestionIndex;
  const result = room.questHistory?.[idx] || null;
  const phase = result ? 'done' : room.questPhase === 'running' ? 'running' : 'ready';
  const stages = getQuestStages(q);
  const total = stages.reduce((s, st) => s + st.riddles.length, 0);
  const now = useNow(phase === 'running');
  const left = phase === 'running' ? getQuestMs(q) - (now - (room.questStartedAt || now)) : getQuestMs(q);
  const timeUp = phase === 'running' && left <= 0;
  const latest = useRef({ room, players });
  latest.current = { room, players };
  const finishing = useRef(false);

  const teamIds = [...new Set((players || []).map(p => getTeamId(p)))];
  const teams = teamIds.map(id => ({ name: id, style: getTeamStyle(id, players), state: getTeamQuestState(room, players, id, q) }))
    .sort((a, b) => b.state.solvedCount - a.state.solvedCount || (a.state.finishedAt ?? Infinity) - (b.state.finishedAt ?? Infinity));
  const allDone = teams.length > 0 && teams.every(t => t.state.done);

  const start = () => updateDoc(doc(db, 'rooms', room.id), { questPhase: 'running', questStartedAt: Date.now(), questId: `${idx}-${Date.now()}` });
  const finish = async () => {
    const { room: r, players: ps } = latest.current;
    if (finishing.current || r.questHistory?.[idx]) return;
    finishing.current = true;
    const res = computeQuestResults(r, ps, q);
    const teamScores = { ...(r.teamScores || {}) };
    res.forEach(x => { if (x.points) teamScores[x.name] = (teamScores[x.name] || 0) + x.points; });
    await updateDoc(doc(db, 'rooms', r.id), { teamScores, [`questHistory.${idx}`]: res, questPhase: 'done' });
  };
  useEffect(() => { finishing.current = false; }, [room.questId]);

  // Sound: Start, jede gelöste Stage, Zeit um
  const prevSolved = useRef(null);
  const solvedSum = teams.reduce((s, t) => s + t.state.solvedCount, 0);
  useEffect(() => {
    if (soundOn && phase === 'running' && prevSolved.current !== null && solvedSum > prevSolved.current) Sound.pop();
    prevSolved.current = solvedSum;
  }, [solvedSum]);
  useEffect(() => { if (soundOn && timeUp) Sound.timeUp(); }, [timeUp]);
  useEffect(() => { if (soundOn && phase === 'done') Sound.fanfare(true); }, [phase]);

  // Klicker/Tastatur: nach Ablauf der Zeit (oder wenn alle fertig sind) Ergebnis zeigen
  useEffect(() => {
    if (isBeamer || phase !== 'running' || !(timeUp || allDone)) return;
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (e.repeat || tag === 'input' || tag === 'textarea') return;
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); finish(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isBeamer, phase, timeUp, allDone]);

  return (
    <div className="max-w-6xl mx-auto py-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="inline-flex bg-[#14284B] text-[#F4E9D4] rounded-full px-5 py-2 text-sm font-black tracking-[0.15em]">🍾 FLASCHENPOST · {stages.length} STAGES · {total} RÄTSEL</div>
          <h2 className="text-6xl mt-3">{q.q || 'Die Flaschenpost'}</h2>
          {q.note && phase === 'ready' && <p className="text-xl text-slate-500 mt-2 whitespace-pre-line">{q.note}</p>}
        </div>
        <div className={`font-mono text-7xl px-8 py-3 rounded-3xl ${timeUp ? 'bg-[#D93A2B] text-white' : left < 60000 && phase === 'running' ? 'bg-[#14284B] text-[#D93A2B] animate-pulse' : 'bg-[#14284B] text-[#D4A12A]'}`}>
          {phase === 'done' ? '🏁' : fmtClock(left)}
        </div>
      </div>

      {phase === 'ready' && (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl p-6 text-lg text-[#14284B] font-semibold space-y-1">
          <div>📱 Löst die Rätsel auf euren Handys. In jeder Stage wählt ihr frei, welches Rätsel ihr angeht – erst wenn alle gelöst sind, geht's zur nächsten Insel.</div>
          <div>💡 Hinweise: {hintMode(q) === 'none' ? 'gibt es diesmal nicht.' : hintMode(q) === 'points' ? `kosten ${hintPoints(q)} Punkt(e).` : `kosten ${hintSeconds(q)} Sekunden Sperre.`}</div>
          <div>🏆 Punkte pro gelöstem Rätsel{(() => { const b = describeQuestBonus(getQuestBonus(q, new Set((players || []).map(p => getTeamId(p))).size)); return b ? ` · ${b}, wenn alles geschafft ist` : ''; })()}.</div>
        </div>
      )}

      {phase !== 'done' && <SeaMap stages={stages} teams={teams} />}

      {phase === 'done' && result && (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl overflow-hidden">
          <div className="grid grid-cols-[3rem_1fr_6rem_6rem_6rem_6rem] gap-2 px-6 py-3 bg-[#14284B] text-[#F4E9D4] text-xs font-black tracking-widest">
            <span>PLATZ</span><span>TEAM</span><span className="text-center">GELÖST</span><span className="text-center">ZEIT</span><span className="text-center">BONUS</span><span className="text-right">PUNKTE</span>
          </div>
          {result.map(r => (
            <div key={r.name} className="grid grid-cols-[3rem_1fr_6rem_6rem_6rem_6rem] gap-2 px-6 py-3 items-center border-t border-[#EFE3CC] text-[#14284B]">
              <span className="text-2xl">{r.place <= 3 ? ['🥇', '🥈', '🥉'][r.place - 1] : `${r.place}.`}</span>
              <span className="flex items-center gap-3 font-bold text-lg min-w-0"><TeamAvatar style={getTeamStyle(r.name, players)} size="sm" /><span className="truncate">{r.name}</span></span>
              <span className="text-center font-bold">{r.solved}/{r.total}</span>
              <span className="text-center">{r.done ? fmtClock(r.time) : '–'}</span>
              <span className="text-center">{r.bonus ? `+${r.bonus}` : '–'}{r.hintDeduction ? <span className="block text-xs text-[#D93A2B]">−{r.hintDeduction} Hinweise</span> : null}</span>
              <span className="text-right font-mono text-3xl text-[#D4A12A]">+{r.points}</span>
            </div>
          ))}
        </div>
      )}

      {!isBeamer && (
        <div className="flex gap-4">
          {phase === 'ready' && <button onClick={start} disabled={total === 0} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl disabled:opacity-40">🍾 Flaschenpost öffnen!</button>}
          {phase === 'running' && (timeUp || allDone) && <button onClick={finish} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">🏁 Ergebnis zeigen</button>}
          {phase === 'running' && !timeUp && !allDone && <button onClick={() => { if (window.confirm('Quest jetzt vorzeitig beenden und auswerten?')) finish(); }} className="px-6 py-4 rounded-2xl border border-[#E6D6B8] text-slate-500 font-bold">Vorzeitig beenden</button>}
          {phase === 'done' && <button onClick={onNext} className="flex-1 bg-emerald-500 text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">{isLastQuestion ? 'Zur Siegerehrung' : 'Weiter'}</button>}
        </div>
      )}
      {total === 0 && !isBeamer && <p className="text-[#D93A2B] font-bold">⚠️ Diese Flaschenpost hat noch keine Rätsel mit Lösung – bitte im Editor ergänzen.</p>}
      {footer}
    </div>
  );
}

// --- HANDY ---
export function QuestPlayerView({ room, q, player, players }) {
  const idx = room.currentQuestionIndex;
  const result = room.questHistory?.[idx] || null;
  const phase = result ? 'done' : room.questPhase === 'running' ? 'running' : 'ready';
  const teamId = getTeamId(player);
  const st = getTeamQuestState(room, players, teamId, q);
  const now = useNow(phase === 'running');
  const left = phase === 'running' ? getQuestMs(q) - (now - (room.questStartedAt || now)) : getQuestMs(q);
  const timeUp = left <= 0;
  const penaltyLeft = Math.max(0, st.penaltyUntil - now);
  const [openId, setOpenId] = useState(null);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState(null); // 'wrong' | 'right'
  const [celebrate, setCelebrate] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [puzzles, setPuzzles] = useState({});      // Fortschritt der Puzzles pro Rätsel (nur auf diesem Gerät)
  const [puzzleDone, setPuzzleDone] = useState({}); // Puzzle gelöst, jetzt fehlt ggf. noch das Lösungswort
  const prevStage = useRef(st.stageIdx);

  useEffect(() => { setOpenId(null); setInput(''); setFeedback(null); setShowLog(false); setPuzzles({}); setPuzzleDone({}); }, [room.questId]);
  useEffect(() => {
    if (phase === 'running' && st.stageIdx > prevStage.current) {
      setCelebrate(st.done ? 'done' : st.stages[st.stageIdx]?.name || 'next');
      vibrate([80, 60, 160]);
      setOpenId(null);
      const t = setTimeout(() => setCelebrate(null), 2600);
      prevStage.current = st.stageIdx;
      return () => clearTimeout(t);
    }
    prevStage.current = st.stageIdx;
  }, [st.stageIdx]);

  const mine = player.quest && player.quest.questId === room.questId ? player.quest : { questId: room.questId, solved: {}, hints: {}, penaltyUntil: 0 };
  const save = (patch) => updateDoc(doc(db, 'players', player.id), { quest: { ...mine, ...patch, questId: room.questId } }).catch(() => {});

  const stage = st.stages[st.stageIdx];
  const riddle = stage?.riddles.find(r => r.id === openId) || null;

  const markSolved = (r) => {
    setFeedback('right'); vibrate(60);
    save({ solved: { ...(mine.solved || {}), [r.id]: Date.now() } });
    setTimeout(() => { setOpenId(null); setInput(''); setFeedback(null); }, 1200);
  };
  const onPuzzleSolved = (r) => {
    if ((r.answers || '').trim()) setPuzzleDone(d => ({ ...d, [r.id]: true })); // jetzt noch das Lösungswort
    else markSolved(r);
  };
  const guessLeft = (r) => (r && r.slowGuess ? Math.max(0, (st.guessLock[r.id] || 0) - now) : 0);
  const check = () => {
    if (!riddle || timeUp || penaltyLeft > 0 || guessLeft(riddle) > 0) return;
    if (isAnswerCorrect(input, riddle.answers, !!riddle.exact)) {
      setFeedback('right'); vibrate(60);
      save({ solved: { ...(mine.solved || {}), [riddle.id]: Date.now() } });
      setTimeout(() => { setOpenId(null); setInput(''); setFeedback(null); }, 900);
    } else {
      setFeedback('wrong'); vibrate(200);
      if (riddle.slowGuess) {
        // Ratebremse: nur dieses Rätsel sperren – 10, 20, dann 30 Sekunden
        const count = (st.wrong[riddle.id] || 0) + 1;
        const secs = Math.min(30, 10 * count);
        save({ wrong: { ...(mine.wrong || {}), [riddle.id]: ((mine.wrong || {})[riddle.id] || 0) + 1 }, guessLock: { ...(mine.guessLock || {}), [riddle.id]: Date.now() + secs * 1000 } });
      }
    }
  };
  const buyHint = () => {
    if (!riddle || st.hints[riddle.id]) return;
    const msg = hintMode(q) === 'points' ? `Hinweis kostet ${hintPoints(q)} Punkt(e). Anzeigen?` : `Hinweis anzeigen?\n\nDanach ist euer ganzes Team ${hintSeconds(q)} Sekunden gesperrt – ihr seht nur den Hinweis, alle anderen Rätsel sind so lange zu.`;
    if (!window.confirm(msg)) return;
    save({ hints: { ...(mine.hints || {}), [riddle.id]: true }, ...(hintMode(q) === 'time' ? { penaltyUntil: Date.now() + hintSeconds(q) * 1000, penaltyFor: riddle.id } : {}) });
  };

  const card = 'bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto';

  if (phase === 'ready') {
    return (
      <div className={`${card} text-center py-12 px-6`}>
        <div className="text-6xl mb-4">🍾</div>
        <h2 className="text-3xl mb-3">{q.q || 'Die Flaschenpost'}</h2>
        <p className="text-slate-500">{st.stages.length} Stages · {st.total} Rätsel · {Math.round(getQuestMs(q) / 60000)} Minuten</p>
        <p className="text-sm text-slate-400 mt-4">Gleich wird die Flaschenpost geöffnet …</p>
      </div>
    );
  }

  if (phase === 'done') {
    const mineRes = result.find(r => r.name === teamId);
    return (
      <div className={`${card} text-center py-12 px-6`}>
        <div className="text-6xl mb-4">{mineRes && mineRes.place <= 3 ? ['🥇', '🥈', '🥉'][mineRes.place - 1] : '🍾'}</div>
        <h2 className="text-3xl mb-2">{mineRes ? `Platz ${mineRes.place}` : 'Quest beendet'}</h2>
        {mineRes && <p className="text-slate-500 text-lg">{mineRes.solved}/{mineRes.total} Rätsel gelöst · +{mineRes.points} Punkte</p>}
      </div>
    );
  }

  if (celebrate) {
    return (
      <div className={`${card} text-center py-16 px-6`}>
        <div className="text-7xl mb-4">{celebrate === 'done' ? '💰' : '🏝️'}</div>
        <h2 className="text-3xl mb-2">{celebrate === 'done' ? 'Schatz gefunden!' : 'Insel erreicht!'}</h2>
        <p className="text-slate-500 text-lg">{celebrate === 'done' ? 'Ihr habt die Flaschenpost geknackt!' : `Weiter geht's: ${celebrate}`}</p>
      </div>
    );
  }

  const header = (
    <>
      <div className="flex items-center justify-between bg-[#14284B] text-[#F4E9D4] rounded-2xl px-4 py-3">
        <span className="text-sm font-black tracking-widest">{st.done ? 'GESCHAFFT!' : `${(stage?.name || '').toUpperCase()} · ${st.stageIdx + 1}/${st.stages.length}`}</span>
        <span className={`font-mono text-2xl ${left < 60000 ? 'text-[#D93A2B]' : 'text-[#D4A12A]'}`}>{fmtClock(left)}</span>
      </div>
      <div className="h-2 rounded-full bg-[#E6D6B8] overflow-hidden"><div className="h-full bg-[#D4A12A] transition-all" style={{ width: `${st.total ? (st.solvedCount / st.total) * 100 : 0}%` }} /></div>
    </>
  );

  // Hinweis gekauft → das ganze Team ist gesperrt, nur der Hinweis ist sichtbar
  if (!st.done && !timeUp && penaltyLeft > 0) {
    const hr = st.stages.flatMap(x => x.riddles).find(r => r.id === st.penaltyFor);
    return (
      <div className="max-w-md mx-auto space-y-4 text-[#14284B]">
        {header}
        <div className={`${card} text-center p-6 space-y-4`}>
          <div className="text-6xl">⛓️</div>
          <h2 className="text-2xl">Kombüse gesperrt!</h2>
          <div className="font-mono text-6xl text-[#D93A2B]">{Math.ceil(penaltyLeft / 1000)}</div>
          <p className="text-slate-500 text-sm">Sekunden – so lange sind alle Rätsel für euer Team zu.</p>
          {hr && hr.hint && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-left">
              <div className="text-xs font-black tracking-widest text-slate-400 mb-1">💡 HINWEIS ZU „{hr.title.toUpperCase()}“</div>
              <div className="text-lg">{hr.hint}</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Logbuch: alle bisher gelösten Rätsel (auch aus früheren Stages) nachlesen
  const logStages = st.stages.slice(0, st.stageIdx + 1).map(x => ({ ...x, riddles: x.riddles.filter(r => st.solved[r.id]) })).filter(x => x.riddles.length);
  if (showLog) {
    return (
      <div className="max-w-md mx-auto space-y-4 text-[#14284B]">
        {header}
        <div className={`${card} p-5 space-y-4`}>
          <button onClick={() => setShowLog(false)} className="text-sm font-bold text-slate-400">← Zurück zu den Rätseln</button>
          <h3 className="text-2xl" style={{ fontFamily: "'DM Serif Display', serif" }}>📜 Logbuch</h3>
          {logStages.length === 0 && <p className="text-slate-500">Noch nichts gelöst.</p>}
          {logStages.map((x, xi) => (
            <div key={xi} className="space-y-2">
              <div className="text-xs font-black tracking-widest text-slate-400">{x.name.toUpperCase()}</div>
              {x.riddles.map(r => (
                <details key={r.id} className="bg-white rounded-xl border border-[#E6D6B8] p-3">
                  <summary className="flex justify-between gap-3 cursor-pointer list-none">
                    <span className="font-bold truncate">✓ {r.title}</span>
                    <span className="font-black text-emerald-700 text-right">{(r.answers || '').trim() ? String(r.answers).split('|')[0].trim() : getRiddleKind(r) === 'slide' ? '🧩 gelöst' : '🔢 gelöst'}</span>
                  </summary>
                  {r.imgUrl && <QuizImage src={r.imgUrl} className="w-full max-h-48 object-contain rounded-lg bg-white mt-3" placeholderClassName="w-full h-32 rounded-lg bg-slate-100 animate-pulse mt-3" />}
                  {r.text && <p className="text-sm whitespace-pre-line mt-3 text-slate-600">{r.text}</p>}
                  {getRiddleKind(r) === 'grid' && r.grid && (
                    <div className="inline-grid gap-1 mt-3" style={{ gridTemplateColumns: `repeat(${r.grid.n}, 2.25rem)` }}>
                      {r.grid.cells.map((v, i) => <div key={i} className={`h-9 rounded-md flex items-center justify-center font-black ${r.grid.given[i] ? 'bg-[#F4E9D4]' : 'bg-emerald-50 text-emerald-700'}`}>{v}</div>)}
                    </div>
                  )}
                </details>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-4 text-[#14284B]">
      {header}

      {st.done && (
        <div className={`${card} text-center py-12 px-6`}>
          <div className="text-6xl mb-3">💰</div>
          <h2 className="text-3xl">Schatz gefunden!</h2>
          <p className="text-slate-500 mt-2">Alle {st.total} Rätsel gelöst – wartet auf die Auswertung.</p>
        </div>
      )}

      {!st.done && timeUp && (
        <div className={`${card} text-center py-12 px-6`}>
          <div className="text-6xl mb-3">⏰</div>
          <h2 className="text-3xl">Zeit abgelaufen!</h2>
          <p className="text-slate-500 mt-2">{st.solvedCount} von {st.total} Rätseln gelöst – gleich kommt die Auswertung.</p>
        </div>
      )}

      {!st.done && !timeUp && !riddle && stage && (
        <div className="space-y-3">
          <p className="text-sm text-slate-500 text-center">Wählt ein Rätsel – die Reihenfolge ist euch überlassen.</p>
          {stage.riddles.map((r, i) => {
            const solved = !!st.solved[r.id];
            return (
              <button key={r.id} onClick={() => !solved && (setOpenId(r.id), setInput(''), setFeedback(null))} disabled={solved}
                className={`w-full text-left flex items-center gap-4 p-4 rounded-2xl border-2 transition-all ${solved ? 'bg-emerald-50 border-emerald-300' : 'bg-[#FFFBF3] border-[#E6D6B8] active:scale-[0.98]'}`}>
                <span className={`w-11 h-11 rounded-xl flex items-center justify-center font-black text-lg flex-shrink-0 ${solved ? 'bg-emerald-500 text-white' : 'bg-[#14284B] text-[#D4A12A]'}`}>{solved ? '✓' : i + 1}</span>
                <span className="flex-1 min-w-0"><b className="block truncate">{r.title}</b><span className="text-xs text-slate-400">{solved ? 'Gelöst' : `${r.points} Punkt${r.points === 1 ? '' : 'e'}`}{st.hints[r.id] ? ' · Hinweis genutzt' : ''}{!solved && guessLeft(r) > 0 ? <b className="text-[#D93A2B]"> · ⏳ {Math.ceil(guessLeft(r) / 1000)} s gesperrt</b> : ''}</span></span>
              </button>
            );
          })}
          {st.solvedCount > 0 && (
            <button onClick={() => setShowLog(true)} className="w-full mt-2 py-3 rounded-2xl border-2 border-dashed border-[#DCC7A0] font-bold text-[#14284B]">📜 Logbuch · {st.solvedCount} gelöste{st.solvedCount === 1 ? 's' : ''} Rätsel ansehen</button>
          )}
        </div>
      )}

      {!st.done && !timeUp && riddle && (
        <div className={`${card} p-5 space-y-4`}>
          <div className="flex justify-between items-center">
            <button onClick={() => { setOpenId(null); setFeedback(null); }} className="text-sm font-bold text-slate-400">← Alle Rätsel dieser Stage</button>
            {st.solvedCount > 0 && <button onClick={() => setShowLog(true)} className="text-sm font-bold text-[#14284B] bg-[#F4E9D4] px-3 py-1 rounded-full">📜 Logbuch</button>}
          </div>
          <h3 className="text-2xl" style={{ fontFamily: "'DM Serif Display', serif" }}>{riddle.title}</h3>
          {riddle.imgUrl && (getRiddleKind(riddle) !== 'slide' || puzzleDone[riddle.id]) && <QuizImage src={riddle.imgUrl} className="w-full max-h-64 object-contain rounded-xl bg-white" placeholderClassName="w-full h-40 rounded-xl bg-slate-100 animate-pulse" />}
          {riddle.text && <p className="text-lg leading-relaxed whitespace-pre-line">{riddle.text}</p>}
          {st.hints[riddle.id] && riddle.hint && <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm"><b>💡 Hinweis:</b> {riddle.hint}</div>}
          {st.solved[riddle.id] ? (
            <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 text-center font-bold text-emerald-700">✓ Schon gelöst</div>
          ) : getRiddleKind(riddle) !== 'text' && !puzzleDone[riddle.id] ? (
            <>
              {getRiddleKind(riddle) === 'slide'
                ? <SlidePuzzle riddle={riddle} state={puzzles[riddle.id]} setState={v => setPuzzles(p => ({ ...p, [riddle.id]: v }))} onSolved={() => onPuzzleSolved(riddle)} disabled={penaltyLeft > 0} />
                : <GridPuzzle riddle={riddle} state={puzzles[riddle.id]} setState={v => setPuzzles(p => ({ ...p, [riddle.id]: v }))} onSolved={() => onPuzzleSolved(riddle)} disabled={penaltyLeft > 0} />}
              {feedback === 'right' && <p className="text-emerald-600 font-bold text-center">✓ Gelöst!</p>}
              {hintMode(q) !== 'none' && riddle.hint && !st.hints[riddle.id] && (
                <button onClick={buyHint} className="w-full text-sm font-bold text-slate-500 py-2">💡 Hinweis holen ({hintMode(q) === 'points' ? `−${hintPoints(q)} Pkt` : `${hintSeconds(q)} s Sperre`})</button>
              )}
            </>
          ) : (
            <>
              {puzzleDone[riddle.id] && <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3 text-center font-bold text-emerald-700">🧩 Puzzle gelöst! Jetzt noch das Lösungswort:</div>}
              <input value={input} onChange={e => { setInput(e.target.value); setFeedback(null); }} onKeyDown={e => { if (e.key === 'Enter') check(); }}
                disabled={penaltyLeft > 0 || guessLeft(riddle) > 0} placeholder={penaltyLeft > 0 ? `Gesperrt – noch ${Math.ceil(penaltyLeft / 1000)} s` : guessLeft(riddle) > 0 ? `⏳ Nicht raten! Noch ${Math.ceil(guessLeft(riddle) / 1000)} s …` : 'Eure Lösung …'}
                className={`w-full p-4 rounded-xl border-2 text-lg outline-none ${feedback === 'wrong' ? 'border-[#D93A2B] bg-red-50' : feedback === 'right' ? 'border-emerald-500 bg-emerald-50' : 'border-[#E6D6B8] bg-white focus:border-[#D4A12A]'}`} />
              {feedback === 'wrong' && <p className="text-[#D93A2B] font-bold text-center">{riddle.slowGuess ? `Leider nicht – dieses Rätsel ist kurz gesperrt. Probiert solange ein anderes!` : 'Leider nicht – versucht es nochmal!'}</p>}
              {riddle.slowGuess && feedback !== 'wrong' && guessLeft(riddle) === 0 && <p className="text-xs text-slate-400 text-center">🎯 Ratebremse: Falsche Antworten sperren dieses Rätsel kurz.</p>}
              {feedback === 'right' && <p className="text-emerald-600 font-bold text-center">✓ Richtig!</p>}
              <button onClick={check} disabled={penaltyLeft > 0 || guessLeft(riddle) > 0 || !input.trim()} className="w-full bg-[#D4A12A] text-white py-4 rounded-2xl font-bold text-lg disabled:opacity-40">🔓 Prüfen</button>
              {hintMode(q) !== 'none' && riddle.hint && !st.hints[riddle.id] && (
                <button onClick={buyHint} className="w-full text-sm font-bold text-slate-500 py-2">💡 Hinweis holen ({hintMode(q) === 'points' ? `−${hintPoints(q)} Pkt` : `${hintSeconds(q)} s Sperre`})</button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
