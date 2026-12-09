import React, { useEffect, useState } from 'react';
import { TeamAvatar } from './ui';
import { getPlayerStyle } from '../lib/helpers';

// --- AUFLÖSUNG DER SCHWARMFRAGE ---
// Schwärme erscheinen vom kleinsten zum größten; der größte kommt zuletzt.
// onMerge(fromKey, toKey) / onSplit(key) nur in der Moderatoren-Ansicht.
export function SwarmReveal({ groups, players, onMerge, onSplit, revealKey }) {
  const ordered = [...groups].reverse(); // kleinste zuerst
  const [shown, setShown] = useState(0);
  const [mergeFrom, setMergeFrom] = useState(null);

  useEffect(() => {
    setShown(0);
    let i = 0;
    const tick = () => { i += 1; setShown(i >= ordered.length ? 999 : i); if (i < ordered.length) timer = setTimeout(tick, i === ordered.length - 1 ? 1600 : 700); };
    let timer = setTimeout(tick, 500);
    return () => clearTimeout(timer);
  }, [revealKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!groups.length) return <p className="text-xl text-slate-500 mt-6">Niemand hat geantwortet.</p>;
  const max = Math.max(...groups.map(g => g.teams.length));
  const visible = ordered.slice(0, Math.max(shown, 0));
  const host = !!onMerge;

  return (
    <div className="mt-6 border-t border-[#E6D6B8] pt-6" style={{ color: '#14284B' }}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h3 className="text-xl font-bold text-slate-600">🐟 Die Schwärme</h3>
        {host && <span className="text-sm text-slate-500">{mergeFrom ? 'Jetzt den Schwarm antippen, zu dem er gehört …' : 'Gehören zwei Schwärme zusammen? Tippe auf „🔗 Zusammenlegen“.'}</span>}
      </div>
      <div className="flex flex-col-reverse gap-3">
        {visible.map(g => {
          const biggest = g.teams.length === max && max >= 2;
          const isFrom = mergeFrom === g.key;
          const canTarget = mergeFrom && !isFrom;
          return (
            <div key={g.key}
              onClick={() => { if (canTarget) { onMerge(mergeFrom, g.key); setMergeFrom(null); } }}
              className={`qk-swarm relative rounded-2xl border-2 p-4 md:p-5 flex flex-wrap items-center gap-4 transition-all ${biggest ? 'bg-emerald-50 border-emerald-500 shadow-lg' : 'bg-[#FFFBF3] border-[#E6D6B8]'} ${canTarget ? 'cursor-pointer ring-4 ring-[#D4A12A]/40 hover:ring-[#D4A12A]' : ''} ${isFrom ? 'opacity-50' : ''}`}
              style={{ animation: 'qkSwimIn 0.6s ease-out' }}>
              <div className="text-3xl md:text-4xl tracking-tighter w-36 flex-shrink-0 text-center" aria-hidden>{'🐟'.repeat(Math.min(g.teams.length, 8))}{g.teams.length > 8 ? '…' : ''}</div>
              <div className="flex-1 min-w-[180px]">
                <div className="text-2xl md:text-3xl font-black leading-tight">{g.label}</div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {g.teams.map(t => t.virtual ? (
                    <span key={t.tId} className="flex items-center gap-1 bg-[#F4E9D4] border border-dashed border-[#B98A1C] rounded-full px-3 py-0.5 text-sm font-bold" title="Vorab-Stimme – zählt mit, bekommt keine Punkte">🎙️ {t.name}</span>
                  ) : (
                    <span key={t.tId} className="flex items-center gap-1.5 bg-white/80 border border-[#E6D6B8] rounded-full pl-1 pr-3 py-0.5 text-sm font-bold" title={t.raw}>
                      <TeamAvatar style={getPlayerStyle(t.member, players)} size="xs" />{t.tId}
                    </span>
                  ))}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-slate-400">{(() => { const real = g.teams.filter(t => !t.virtual).length, v = g.teams.length - real; return `${real} ${real === 1 ? 'Team' : 'Teams'}${v ? ` + 🎙️ ${v}` : ''}`; })()}</div>
                <div className={`text-2xl font-black ${g.points > 0 ? 'text-emerald-600' : 'text-slate-300'}`}>{g.points > 0 ? `+${g.points}` : '0'}</div>
              </div>
              {host && (
                <div className="w-full flex gap-2 justify-end -mb-1" onClick={e => e.stopPropagation()}>
                  {g.parts && g.parts.length > 1 && <button onClick={() => onSplit(g.key)} className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-lg">✂️ Wieder trennen</button>}
                  {groups.length > 1 && <button onClick={() => setMergeFrom(isFrom ? null : g.key)} className="text-xs font-bold text-[#14284B] bg-[#F4E9D4] px-3 py-1.5 rounded-lg">{isFrom ? 'Abbrechen' : '🔗 Zusammenlegen'}</button>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {shown < ordered.length && <p className="text-center text-slate-400 font-bold mt-4 animate-pulse">🐟 Die Schwärme sammeln sich …</p>}
      <style>{`@keyframes qkSwimIn { from { opacity: 0; transform: translateX(-40px); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}
