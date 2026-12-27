import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle, Clock, Pause, Play, Trophy } from 'lucide-react';
import { GeoMap, MapErrorBoundary } from '../components/GeoMap';
import { Confetti, LifeRingTimer, QuizImage, TeamAvatar, ZoomImage, useZoomProgress } from '../components/ui';
import { calculateDistance, countOrderCorrect, fmtPts, getMediaType, getOrderItems, getOrderShuffle, getPlayerStyle, getPodiumSize, getQuestionNumber, getRoundEndSteps, getRoundNumber, getRoundProgress, getRoundSummary, getSortedTeams, getTeamId, isInfoItem, isManualGraded, isRankRevealed, isSlideLike, getJokerScope, jokerUsedInScope, usedJokerAt, vibrate } from '../lib/helpers';
import { FitStage, SlideCanvas, getSlideLayout } from '../components/Slides';
import { RegattaPlayerView } from '../components/Regatta';
import { QuestPlayerView } from '../components/Quest';
import { GlasenPlayerView } from '../components/Glasen';
import { ARCADE_TYPES, ArcadePlayerView } from '../components/Arcade';
import { computeSwarmResult } from '../lib/swarm';
import { getGeoBetTiers, isGeoBet } from '../lib/geoScoring';
import { fmtSec, getStopSec, isZoomStop } from '../lib/zoomStop';
import { ZoomStopPlayer } from '../components/ZoomStop';

export function PlayerDashboard({ room, player, players, onAnswer, onBuzz, onUseJoker, onZoomStop }) {
  const q = room.questions[room.currentQuestionIndex];
  
  const initialAnswer = () => q.type === 'geo' ? null : q.type === 'order' ? getOrderShuffle(q) : '';
  const [v, setV] = useState(initialAnswer);
  const [geoBet, setGeoBet] = useState(null); // 🎯 Umkreis-Wette: gewählte Stufe { km, points }
  const [answerIdx, setAnswerIdx] = useState(room.currentQuestionIndex); // zu welcher Frage gehören v / geoBet?
  const freshAnswer = answerIdx === room.currentQuestionIndex;
  const zoomProgress = useZoomProgress(room, q);
  const [qStartTime, setQStartTime] = useState(Date.now());
  const sortedTeams = getSortedTeams(players, room);
  
  useEffect(() => {
    setV(initialAnswer());
    setGeoBet(null);
    setAnswerIdx(room.currentQuestionIndex);
    setQStartTime(Date.now()); 
  }, [room.currentQuestionIndex, q.type]);

  // Vibration: neue Frage, Ergebnis
  useEffect(() => {
    if (room.status === 'active' && !isInfoItem(q)) vibrate(60);
  }, [room.currentQuestionIndex]);
  useEffect(() => {
    if (!player || room.status !== 'revealed') return;
    const needsGrading = isManualGraded(q);
    if (needsGrading && !player.corrected) return;
    if (player.wasCorrect === true) vibrate([80, 60, 140]);
    else if (player.wasCorrect === false) vibrate(250);
  }, [player?.wasCorrect, player?.corrected, room.status]);

  if (!player) return null;
  
  const hasAnswered = player.currentAnswer !== null && player.currentAnswer !== undefined && player.currentAnswer !== "";
  const timeIsUp = q.timer > 0 && room.timeLeft === 0 && room.status === 'active';
  const isJokerActiveNow = usedJokerAt(player, room.currentQuestionIndex);
  
  const isLockedOut = (room.buzzerLockedOut || []).includes(player.id);

  const handleBuzzClick = () => {
    try {
        const audio = new Audio('/buzzer.mp3');
        audio.play().catch(e => console.log("Sound konnte nicht abgespielt werden:", e));
    } catch(err) {}
    const reactionTimeMs = Date.now() - qStartTime;
    vibrate(120);
    onBuzz(reactionTimeMs);
  };

  if (room.status === 'lobby') return (
    <div className="text-center py-20 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-sm mx-auto text-[#14284B]">
      <div className="mb-6"><TeamAvatar style={getPlayerStyle(player, players)} size="xl" /></div>
      <h2 className="text-2xl font-bold">Hallo {player.name}!</h2>
      {player.team && <div className="mt-4 text-lg font-bold inline-block px-6 py-2 rounded-full border-2" style={{ color: getPlayerStyle(player, players).color, borderColor: getPlayerStyle(player, players).color, backgroundColor: `${getPlayerStyle(player, players).color}12` }}>Dein Team: {player.team}</div>}
      <p className="mt-8 animate-pulse text-[#D4A12A]">Warte auf Start...</p>
    </div>
  );
  
  if (room.status === 'finished') {
    const myTeamId = player.team && player.team.trim() !== "" ? player.team.trim() : player.name;
    const myTeam = sortedTeams.find(t => t.name === myTeamId);
    const myRank = myTeam?.rank || 0;
    const shared = myRank > 0 && sortedTeams.filter(t => t.rank === myRank).length > 1;
    
    const podiumStepP = room.podiumStep ?? getPodiumSize(sortedTeams);
    if (myRank > 0 && !isRankRevealed(myRank, sortedTeams, podiumStepP)) {
      return (
        <div className="text-center py-20 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-sm mx-auto text-[#14284B]">
          <div className="text-6xl mb-6 animate-bounce">🥁</div>
          <h2 className="text-2xl font-bold mb-2">Siegerehrung läuft!</h2>
          <p className="text-slate-500 px-6">Schau nach vorne – gleich wird enthüllt, wo ihr gelandet seid …</p>
        </div>
      );
    }

    return (
      <div className="text-center py-20 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-sm mx-auto text-[#14284B] relative overflow-hidden">
        {myRank <= 3 && <Confetti />} 
        <Trophy size={64} className="mx-auto text-[#D4A12A] mb-6 relative z-10"/>
        <h2 className="text-2xl font-bold mb-2 relative z-10">Quiz beendet!</h2>
        
        <div className="mt-6 mb-8 relative z-10">
            <p className="text-sm text-slate-400 font-bold uppercase tracking-widest mb-2">{myTeam && myTeam.players.length > 1 ? 'Eure Team-Punkte' : 'Eure Punkte'}</p>
            <div className="text-6xl font-bold text-[#D4A12A]">{myTeam?.totalScore || 0}</div>
        </div>

        <div className="text-xl font-bold text-emerald-600 bg-emerald-50 inline-block px-6 py-3 rounded-full border border-emerald-100 relative z-10">Platz {myRank}{sortedTeams.length ? ` von ${sortedTeams.length}` : ''}{shared ? ' (geteilt)' : ''}</div>
      </div>
    );
  }
  
  if (q.type === 'regatta') return <RegattaPlayerView room={room} q={q} player={player} players={players} />;
  if (q.type === 'quest') return <QuestPlayerView room={room} q={q} player={player} players={players} />;
  if (q.type === 'glasen') return <GlasenPlayerView room={room} q={q} player={player} players={players} />;
  if (ARCADE_TYPES.includes(q.type)) return <ArcadePlayerView room={room} q={q} player={player} players={players} />;

  if (q.type === 'roundEnd') {
    // Eigene Bilanz erst zeigen, wenn der Beamer die Wertung aufgedeckt hat – sonst wäre die Spannung weg
    const sum = getRoundSummary(room, players);
    const steps = getRoundEndSteps(q, room, players);
    const shown = steps.slice(0, Math.min(steps.length, room.slideStep || 0));
    const rankSteps = steps.filter(k => ['winner', 'roundRank', 'total'].includes(k));
    const showMine = rankSteps.length === 0 || shown.some(k => ['winner', 'roundRank', 'total'].includes(k));
    const myTeam = getTeamId(player);
    const mine = (sum.roundRows || []).find(r => r.name === myTeam);
    const mineTotal = (sum.totalRows || []).find(r => r.name === myTeam);
    return (
      <div className="text-center py-8 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto text-[#14284B] px-5">
        <div className="text-5xl mb-3">🏁</div>
        <div className="text-sm font-black tracking-[0.25em] text-[#2B4470] mb-1">RUNDE {sum.roundNo || ''} GESCHAFFT!</div>
        <h2 className="text-3xl font-bold text-[#D4A12A] mb-1">Das war: {sum.title}</h2>
        <p className="text-slate-500 text-sm mb-5">{sum.questionCount} {sum.questionCount === 1 ? 'Frage' : 'Fragen'} gespielt{sum.gameCount ? ` · ${sum.gameCount} ${sum.gameCount === 1 ? 'Spiel' : 'Spiele'}` : ''}</p>
        {showMine && mine ? (
          <div className="space-y-3">
            <div className="bg-[#14284B] text-white rounded-2xl p-5">
              <div className="text-xs font-black tracking-widest uppercase text-[#B9A274] mb-1">Eure Runde</div>
              <div className="text-5xl font-black text-[#D4A12A]">+{fmtPts(mine.totalScore || 0)}</div>
              <div className="font-bold mt-1">{mine.rank === 1 && mine.totalScore > 0 ? '🏆 Rundensieger!' : `Platz ${mine.rank} von ${(sum.roundRows || []).length} in dieser Runde`}</div>
            </div>
            {shown.includes('total') && mineTotal && <div className="text-sm font-bold text-slate-500">Gesamt: Platz {mineTotal.rank} · {fmtPts(mineTotal.totalScore || 0)} Punkte</div>}
          </div>
        ) : (
          <p className="text-slate-500">👀 Schau nach vorne – gleich gibt's die Auswertung!</p>
        )}
      </div>
    );
  }

  if (isSlideLike(q)) {
    const lay = getSlideLayout(q);
    return (
      <div className="text-center py-8 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto text-[#14284B] px-4">
        {q.showImg ? (
          <div className="w-full rounded-2xl overflow-hidden bg-black" style={{ aspectRatio: '16 / 9' }}>
            <FitStage><SlideCanvas q={q} room={room} /></FitStage>
          </div>
        ) : q.type === 'round' ? (
          <div className="py-8">
            <div className="text-5xl mb-4">🎬</div>
            <div className="text-sm font-black tracking-[0.3em] text-[#2B4470] mb-2">RUNDE {getRoundNumber(room.questions, room.currentQuestionIndex)}</div>
            <h2 className="text-3xl font-bold text-[#D4A12A]">{q.q}</h2>
            <p className="text-slate-500 mt-4">Gleich geht's los …</p>
          </div>
        ) : lay === 'pause' ? (
          <div className="py-10">
            <div className="text-6xl mb-6">☕</div>
            <h2 className="text-2xl font-bold mb-2 text-[#D4A12A]">{q.q || 'Kurze Pause'}</h2>
            <p className="text-slate-500">Gleich geht's weiter …</p>
          </div>
        ) : (
          <div className="py-10">
            <div className="text-6xl mb-6">👀</div>
            <h2 className="text-2xl font-bold mb-2 text-[#D4A12A]">Schau nach vorne!</h2>
            <p className="text-slate-500">Gleich geht's weiter …</p>
          </div>
        )}
      </div>
    );
  }

  if (q.type === 'break') {
    const myTeamId = player.team && player.team.trim() !== "" ? player.team.trim() : player.name;
    const myTeam = sortedTeams.find(t => t.name === myTeamId);
    const myRank = sortedTeams.find(t => t.name === myTeamId)?.rank || 0;
    
    return (
      <div className="text-center py-16 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto text-[#14284B]">
        <h2 className="text-3xl font-bold mb-6 text-[#D4A12A]">⏸️ {q.q || 'Pause'}</h2>
        <p className="mb-8 text-lg font-medium text-slate-500 px-6">Zeit zum Durchatmen! Schau auf den Beamer für den aktuellen Zwischenstand.</p>
        
        <div className="bg-[#F8EFDF] py-6 px-4 mx-6 rounded-2xl border border-[#E6D6B8] mb-6">
            <p className="text-sm text-slate-400 font-bold uppercase tracking-widest mb-1">Eure Team-Punkte</p>
            <div className="text-5xl font-bold text-[#D4A12A]">{myTeam?.totalScore || 0}</div>
        </div>

        <div className="text-lg font-bold text-[#14284B] bg-[#FFFBF3] inline-block px-6 py-2 rounded-full border border-[#DCC7A0]">
            Aktueller Platz: {myRank}
        </div>
      </div>
    );
  }

  const renderJokerArea = () => {
      if (room.status !== 'active') return null;
      const scope = getJokerScope(room, room.currentQuestionIndex);
      if (!scope) return null; // jokerfreie Runde/Frage – gar nichts anzeigen
      if (isJokerActiveNow) {
          return (
              <div className="mb-6">
                  <div className="bg-amber-100 text-amber-700 font-bold py-4 rounded-2xl text-center border-2 border-amber-400 shadow-inner">
                      🌟 Joker gesetzt – diese Frage zählt doppelt!
                  </div>
              </div>
          );
      }
      if (q.type === 'step' && hasAnswered) {
          // Stufenrätsel: Nach dem Einloggen kommen weitere Hinweise – dann wäre der Joker ein Freifahrtschein
          return <div className="mb-6 text-center text-xs font-bold text-slate-400">🃏 Beim Stufenrätsel geht der Joker nur vor dem Einloggen.</div>;
      }
      if (jokerUsedInScope(player, scope)) {
          return (
              <div className="mb-6 text-center text-xs font-bold text-slate-400">🃏 Euer Joker {scope === 'quiz' ? 'ist schon gespielt' : 'für diese Runde ist schon gespielt'}</div>
          );
      }
      return (
        <div className="mb-6">
            <button onClick={() => onUseJoker(scope)} className="w-full bg-gradient-to-r from-amber-400 to-amber-500 text-white font-bold py-4 rounded-2xl shadow-lg hover:scale-[1.02] transition-transform flex items-center justify-center gap-2">
                <Trophy size={22}/> 🌟 Joker setzen – doppelte Punkte
            </button>
            <p className="text-[11px] text-center text-slate-400 mt-1.5">{scope === 'quiz' ? 'Einmal pro Quiz.' : 'Einmal pro Runde – setzt ihn bei der Frage, bei der ihr euch am sichersten seid.'}</p>
        </div>
      );
  }

  let successText = 'Punkt für euch!';
  const swarmInfo = q.type === 'swarm' && room.status === 'revealed' ? (() => {
      const res = computeSwarmResult(q, players, room.swarmMerges?.[room.currentQuestionIndex] || {}, room.currentQuestionIndex);
      const g = res.groups.find(gr => gr.teams.some(t => t.tId === getTeamId(player)));
      return { group: g, points: res.teamPoints[getTeamId(player)] || 0 };
  })() : null;
  if (player.wasCorrect) {
      if (q.type === 'swarm' && swarmInfo) {
          successText = `🐟 Mit dem Schwarm geschwommen! ${swarmInfo.points} Punkt${swarmInfo.points === 1 ? '' : 'e'} für euch!`;
      } else if (q.type === 'estimation' && player.isBullseye) {
          successText = isJokerActiveNow ? '🎯🌟 VOLLTREFFER! 4 Punkte für euch!' : '🎯 VOLLTREFFER! 2 Punkte für euch!';
      } else if ((isManualGraded(q) || q.type === 'order') && player.currentAwardedPoints !== undefined) {
          successText = isJokerActiveNow ? `🌟 ${fmtPts(player.currentAwardedPoints)} Punkte für euch!` : `${fmtPts(player.currentAwardedPoints)} Punkt${player.currentAwardedPoints !== 1 ? 'e' : ''} für euch!`;
      } else {
          successText = isJokerActiveNow ? '🌟 2 Punkte für euch!' : 'Punkt für euch!';
      }
  }

  if (q.type === 'buzzer') {
    return (
      <div className="max-w-md mx-auto space-y-6 text-center text-[#14284B]">
        <div className="flex justify-between items-center text-xs font-bold text-slate-400 uppercase tracking-widest mb-6">
            <span>{(() => { const rp = getRoundProgress(room.questions, room.currentQuestionIndex); return rp ? `Runde ${rp.roundNo} · Frage ${rp.qNo}/${rp.qCount}` : `Frage ${getQuestionNumber(room.questions, room.currentQuestionIndex)}`; })()}</span>
            <span className="text-[#D4A12A]">Persönliche Punkte: {player.score}</span>
        </div>
        
        {q.imgUrl && q.showImg && getMediaType(q.imgUrl) === 'image' && <QuizImage src={q.imgUrl} className="w-full h-40 object-contain rounded-xl bg-slate-50 p-2 border border-[#EFE3CC] mb-6"/>}
        {q.imgUrl && q.showImg && (getMediaType(q.imgUrl) === 'youtube' || getMediaType(q.imgUrl) === 'audio') && (
           <div className="w-full h-32 bg-slate-800 rounded-xl flex flex-col items-center justify-center text-[#8C7A55] shadow-sm mb-6 border border-slate-700">
              <Play size={32} className="mb-2 opacity-50"/>
              <span className="text-sm font-bold uppercase tracking-widest">Achtung Beamer</span>
              <span className="text-xs text-slate-400 mt-1">Audio / Video läuft beim Quizmaster</span>
           </div>
        )}

        <h2 className="text-2xl font-bold mb-6">{q.q || 'Macht euch bereit...'}</h2>

        {renderJokerArea()}
        
        {room.status === 'active' && !room.buzzerWinner && isLockedOut && (
            <div className="w-64 h-64 rounded-full bg-slate-200 border-8 border-slate-300 shadow-inner mx-auto flex items-center justify-center mt-8 cursor-not-allowed">
                <span className="text-3xl font-black text-slate-400 uppercase tracking-widest">Gesperrt</span>
            </div>
        )}

        {room.status === 'active' && !room.buzzerWinner && !isLockedOut && (
            <button onClick={handleBuzzClick} className="w-64 h-64 rounded-full bg-red-600 border-8 border-red-800 shadow-[0_10px_0_#7f1d1d,0_0_50px_rgba(220,38,38,0.3)] active:translate-y-[10px] active:shadow-none transition-all mx-auto flex items-center justify-center mt-8">
                <span className="text-4xl font-black text-white">BUZZER</span>
            </button>
        )}
        
        {room.status === 'active' && room.buzzerWinner && room.buzzerWinner === player.id && <div className="py-12 bg-red-50 rounded-3xl border-2 border-red-500 animate-pulse text-3xl font-bold text-red-500 mt-8">DU BIST DRAN!</div>}
        
        {room.status === 'revealed' && typeof player.wasCorrect === 'boolean' && (
            <div className="mt-8 space-y-4">
                <div className={`py-10 rounded-3xl border-2 text-center ${player.wasCorrect?'bg-emerald-50 border-emerald-500 text-emerald-500':'bg-red-50 border-red-500 text-red-500'}`}>
                    <h3 className="text-2xl font-bold">{player.wasCorrect ? successText : q.type === 'swarm' ? '🐟 Diesmal gegen den Strom – kein Punkt.' : 'Leider kein Punkt.'}</h3>
                 {isZoomStop(q) && getStopSec(player, room.currentQuestionIndex) !== null && (
                     <p className="mt-3 text-[#14284B] font-semibold">⏱ Gestoppt nach {fmtSec(getStopSec(player, room.currentQuestionIndex))}{player.currentAnswer ? ` · „${player.currentAnswer}“` : ''}</p>
                 )}
                 {swarmInfo && swarmInfo.group && (
                     <p className="mt-3 text-[#14284B] font-semibold">Euer Schwarm: <b>„{swarmInfo.group.label}“</b> · {swarmInfo.group.teams.length} {swarmInfo.group.teams.length === 1 ? 'Stimme' : 'Stimmen'}</p>
                 )}
                    {q.correctValue && (
                        <div className="mt-6">
                            <span className="text-xs uppercase font-bold tracking-widest opacity-70 block mb-2 text-slate-500">Richtige Lösung:</span>
                            <span className="text-2xl font-black bg-[#FFFBF3] px-6 py-3 rounded-xl shadow-sm border border-slate-200 inline-block text-[#0E1D38]">
                                {q.correctValue}
                            </span>
                        </div>
                    )}
                </div>

                {(q.note || q.noteImg) && (
                    <div className="bg-blue-50 border border-blue-200 p-6 rounded-3xl text-left shadow-sm">
                        <span className="text-xs uppercase font-bold tracking-widest text-blue-500 block mb-2">💡 Schon gewusst?</span>
                        {q.noteImg && <QuizImage src={q.noteImg} className="w-full max-h-56 object-contain rounded-xl bg-white mb-3" placeholderClassName="w-full h-32 rounded-xl bg-slate-100 animate-pulse mb-3" />}
                        {q.note && <p className="text-[#14284B] text-sm leading-relaxed whitespace-pre-line">{q.note}</p>}
                    </div>
                )}
            </div>
        )}
      </div>
    );
  }
  
  return (
    <div className="max-w-md mx-auto space-y-6 text-[#14284B]">
      <div className="flex justify-between items-center text-xs font-bold text-slate-400 uppercase tracking-widest">
        <span className="flex items-center gap-2"><TeamAvatar style={getPlayerStyle(player, players)} size="xs" /> {(() => { const rp = getRoundProgress(room.questions, room.currentQuestionIndex); return rp ? `Runde ${rp.roundNo} · Frage ${rp.qNo}/${rp.qCount}` : `Frage ${getQuestionNumber(room.questions, room.currentQuestionIndex)}`; })()}</span>
        {getJokerScope(room, room.currentQuestionIndex) && !isJokerActiveNow && !(q.type === 'step' && hasAnswered) && !jokerUsedInScope(player, getJokerScope(room, room.currentQuestionIndex)) && <span className="text-amber-500 font-black bg-amber-50 px-2 py-1 rounded">🌟 JOKER MÖGLICH</span>}
        {isJokerActiveNow && <span className="text-amber-600 font-black animate-pulse bg-amber-100 px-2 py-1 rounded">🌟 x2</span>}
        {q.timer === 0 && <span className="flex items-center gap-1 text-[#D4A12A]"><Clock size={12}/> ∞</span>}
      </div>

      {q.timer > 0 && room.status === 'active' && !timeIsUp && (
        <div className="flex justify-center my-4">
           <LifeRingTimer timeLeft={room.timeLeft} total={q.timer} paused={room.timerPaused} size={92} />
        </div>
      )}

      <h2 className="text-2xl font-bold leading-tight mb-2">{q.q}</h2>
      
      {q.type === 'zoom' && q.imgUrl && q.showImg && !isZoomStop(q) && <ZoomImage q={q} progress={zoomProgress} revealed={room.status === 'revealed'} maxH="28vh" />}
      {q.type !== 'zoom' && q.imgUrl && q.showImg && getMediaType(q.imgUrl) === 'image' && <QuizImage src={q.imgUrl} className="w-full h-48 object-contain rounded-xl bg-slate-50 p-2 border border-[#EFE3CC] shadow-sm"/>}
      {q.imgUrl && q.showImg && (getMediaType(q.imgUrl) === 'youtube' || getMediaType(q.imgUrl) === 'audio') && (
         <div className="w-full h-32 bg-slate-800 rounded-xl flex flex-col items-center justify-center text-[#8C7A55] shadow-sm mb-6 border border-slate-700">
            <Play size={32} className="mb-2 opacity-50"/>
            <span className="text-sm font-bold uppercase tracking-widest">Achtung Beamer</span>
            <span className="text-xs text-slate-400 mt-1">Audio / Video läuft beim Quizmaster</span>
         </div>
      )}

      {q.type === 'step' && room.status === 'active' && (
        <div className="space-y-3 mb-6">
            <h3 className="font-bold text-slate-500 uppercase tracking-widest text-xs">Aktuelle Hinweise:</h3>
            {q.steps && q.steps.slice(0, (room.currentStepIndex || 0) + 1).map((s, idx) => (
                <div key={idx} className="bg-[#F8EFDF] border border-[#E6D6B8] p-3 rounded-xl shadow-sm text-sm">
                    <span className="font-bold text-[#14284B] mr-2">{idx + 1}.</span> {s.text}
                </div>
            ))}
        </div>
      )}

      {renderJokerArea()}
      
      {isZoomStop(q) && room.status === 'active' && (
        <ZoomStopPlayer q={q} room={room} player={player} onAnswer={onAnswer} onStop={sec => onZoomStop && onZoomStop(sec)} />
      )}

      {room.status === 'active' && !hasAnswered && !timeIsUp && !isZoomStop(q) && (
        <div className="space-y-3 pt-2">
          {q.type === 'multiple' && q.options.map((o,i)=><button key={i} onClick={()=>onAnswer(i)} className="w-full flex items-center gap-4 bg-[#FFFBF3] p-4 rounded-2xl text-left border border-[#E6D6B8] shadow-sm font-medium active:bg-[#F8EFDF] active:scale-[0.98] transition-all"><span className="w-10 h-10 rounded-xl bg-[#14284B] text-[#D4A12A] font-black flex items-center justify-center flex-shrink-0">{'ABCD'[i]}</span><span className="flex-1">{o}</span></button>)}
          
          {q.type === 'order' && (() => {
              const items = getOrderItems(q);
              const cur = Array.isArray(v) && v.length === items.length ? v : getOrderShuffle(q);
              const move = (i, dir) => { const n = [...cur]; const j = i + dir; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; setV(n); };
              return (
                <div className="space-y-3">
                  {q.orderHint && <p className="text-sm text-slate-500 text-center font-semibold">↕️ {q.orderHint}</p>}
                  {cur.map((itemIdx, pos) => (
                    <div key={itemIdx} className="flex items-center gap-2 bg-[#FFFBF3] p-3 rounded-2xl border border-[#E6D6B8] shadow-sm transition-all">
                      <span className="w-9 h-9 rounded-xl bg-[#F8EFDF] text-[#14284B] font-black flex items-center justify-center flex-shrink-0">{pos + 1}</span>
                      <span className="flex-1 font-medium leading-snug">{items[itemIdx]}</span>
                      <button onClick={() => move(pos, -1)} disabled={pos === 0} className="p-3 rounded-xl bg-slate-50 active:bg-[#F0E3C8] disabled:opacity-25" aria-label="Nach oben"><ArrowUp size={20}/></button>
                      <button onClick={() => move(pos, 1)} disabled={pos === cur.length - 1} className="p-3 rounded-xl bg-slate-50 active:bg-[#F0E3C8] disabled:opacity-25" aria-label="Nach unten"><ArrowDown size={20}/></button>
                    </div>
                  ))}
                  <button onClick={() => onAnswer(cur)} className="w-full bg-[#D4A12A] text-white py-4 rounded-2xl font-bold shadow-md">Reihenfolge einloggen</button>
                </div>
              );
          })()}

          {q.type === 'swarm' && q.swarmMode === 'choice' && (q.options || []).map((o, i) => (o || '').trim() && <button key={i} onClick={() => onAnswer(i)} className="w-full flex items-center gap-4 bg-[#FFFBF3] p-4 rounded-2xl text-left border border-[#E6D6B8] shadow-sm font-medium active:bg-[#F8EFDF] active:scale-[0.98] transition-all"><span className="w-10 h-10 rounded-xl bg-[#14284B] text-[#D4A12A] font-black flex items-center justify-center flex-shrink-0">{'ABCDEF'[i]}</span><span className="flex-1">{o}</span></button>)}
          {q.type === 'swarm' && <p className="text-xs text-slate-400 text-center">🐟 Tippt, was die meisten anderen Teams sagen werden!</p>}

          {(q.type === 'text' || q.type === 'estimation' || q.type === 'step' || q.type === 'zoom' || (q.type === 'swarm' && q.swarmMode !== 'choice')) && (
              <div className="space-y-4">
                  <input type={q.type==='estimation'?'number':'text'} className="w-full bg-slate-50 p-5 rounded-2xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" value={v} onChange={e=>setV(e.target.value)} placeholder="Antwort..."/>
                  <button onClick={()=>onAnswer(v)} disabled={!v} className="w-full bg-[#D4A12A] text-white py-4 rounded-2xl font-bold shadow-md disabled:opacity-50">
                      Abschicken
                  </button>
              </div>
          )}
          
          {/* NATIVE SPIELER MAP (Ohne Text, limitierter Zoom) */}
          {q.type === 'geo' && (
              <div className="space-y-4">
                  <div className="w-full rounded-2xl overflow-hidden border border-[#DCC7A0] z-0 relative shadow-sm" style={{ height: '350px' }}>
                      <MapErrorBoundary>
                          <GeoMap 
                              key={`player-${room.currentQuestionIndex}`}
                              lat={freshAnswer ? v?.lat : undefined} 
                              lng={freshAnswer ? v?.lng : undefined} 
                              isTarget={false} 
                              onMapClick={setV} 
                              hideLabels={true} 
                              mapStyle={q.mapStyle || 'comic'}
                              startView={q.startView || 'europe'}
                              circleKm={freshAnswer && isGeoBet(q) && v && v.lat ? geoBet?.km : null}
                          />
                      </MapErrorBoundary>
                  </div>
                  <p className="text-xs text-slate-500 text-center -mt-1">{v && v.lat ? '📍 Die Nadelspitze zählt. Zum Feinjustieren reinzoomen und den Pin am Kopf verschieben.' : 'Tippe auf die Karte, um deine Pinnnadel zu setzen.'}</p>
                  {isGeoBet(q) && (
                    <div className={`rounded-2xl border border-[#E6D6B8] bg-[#FFFBF3] p-3 ${v && v.lat ? '' : 'opacity-50 pointer-events-none'}`}>
                      <div className="text-xs font-black tracking-widest text-slate-500 text-center mb-2">🎯 WIE SICHER SEID IHR?</div>
                      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${getGeoBetTiers(q).length}, minmax(0,1fr))` }}>
                        {getGeoBetTiers(q).map(t => {
                          const on = geoBet && geoBet.km === t.km && geoBet.points === t.points;
                          return (
                            <button key={`${t.km}-${t.points}`} onClick={() => setGeoBet(t)} className={`rounded-xl py-2 px-1 border-2 transition-all ${on ? 'bg-[#14284B] border-[#14284B] text-white scale-105' : 'bg-white border-[#E6D6B8] text-[#14284B]'}`}>
                              <div className="text-xl font-black leading-none">{t.points} P</div>
                              <div className={`text-xs font-bold mt-1 ${on ? 'text-[#D4A12A]' : 'text-slate-500'}`}>{t.km} km</div>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-slate-400 text-center mt-2">Kleiner Kreis = mehr Punkte. Liegt das Ziel im Kreis, gibt's die Punkte – sonst 0.</p>
                    </div>
                  )}
                  <button onClick={()=>onAnswer(isGeoBet(q) ? { ...v, betKm: geoBet.km, betPoints: geoBet.points } : v)} disabled={!v || !v.lat || (isGeoBet(q) && !geoBet)} className="w-full bg-[#D4A12A] text-white py-4 rounded-2xl font-bold shadow-md disabled:opacity-50">
                      {isGeoBet(q) && v && v.lat && !geoBet ? 'Erst Kreis wählen' : 'Pin einloggen'}
                  </button>
              </div>
          )}
        </div>
      )}

      {room.status === 'active' && !hasAnswered && timeIsUp && !isZoomStop(q) && (
        <div className="text-center py-12 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-inner text-red-500 font-bold text-lg flex flex-col items-center gap-2">
           <Clock size={32}/> Zeit abgelaufen!
           <span className="text-sm text-slate-400 mt-2 font-normal">Warte auf Auflösung...</span>
        </div>
      )}
      
      {hasAnswered && room.status === 'active' && !isZoomStop(q) && <div className="text-center py-12 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-inner text-[#D4A12A] font-bold text-lg flex flex-col items-center gap-2"><CheckCircle size={32}/> Antwort eingeloggt!</div>}
      
      {room.status === 'revealed' && isManualGraded(q) && !player.corrected && (
          <div className="py-12 rounded-3xl border-2 text-center bg-slate-50 border-[#E6D6B8] text-slate-400 shadow-inner animate-pulse">
             <h3 className="text-xl font-bold">{q.type === 'geo' && room.geoStage === 'pins' ? '📍 Alle Tipps sind jetzt vorne zu sehen!' : 'Quizmaster wertet aus...'}</h3>
             <p className="text-sm mt-2">{q.type === 'geo' && room.geoStage === 'pins' ? 'Gleich wird das Ziel aufgelöst …' : 'Warte auf die Entscheidung.'}</p>
          </div>
      )}
      
      {room.status === 'revealed' && (!isManualGraded(q) || player.corrected) && typeof player.wasCorrect === 'boolean' && (
         <div className="mt-8 space-y-4">
             <div className={`py-10 rounded-3xl border-2 text-center ${player.wasCorrect?'bg-emerald-50 border-emerald-500 text-emerald-500':'bg-red-50 border-red-500 text-red-500'}`}>
                 <h3 className="text-2xl font-bold">{player.wasCorrect ? successText : 'Leider kein Punkt.'}</h3>
                 
                 {q.type === 'geo' && player.currentAnswer?.lat && (
                     <div className="mt-6">
                         <span className="text-xs uppercase font-bold tracking-widest opacity-70 block mb-2 text-slate-500">Dein Ergebnis:</span>
                         <span className="text-2xl font-black bg-[#FFFBF3] px-6 py-3 rounded-xl shadow-sm border border-slate-200 inline-block text-[#0E1D38]">
                             {calculateDistance(Number(q.targetLat) || 51.165, Number(q.targetLng) || 10.451, Number(player.currentAnswer.lat), Number(player.currentAnswer.lng)).toFixed(1)} km entfernt
                         </span>
                         {isGeoBet(q) && player.currentAnswer.betKm && (
                           <span className="block mt-3 text-sm font-bold text-slate-600">🎯 Eure Wette: {player.currentAnswer.betKm} km-Kreis für {player.currentAnswer.betPoints} {Number(player.currentAnswer.betPoints) === 1 ? 'Punkt' : 'Punkte'}</span>
                         )}
                     </div>
                 )}

                 {q.type === 'order' && (
                     <div className="mt-6 text-left bg-[#FFFBF3] rounded-2xl p-4 border border-slate-200 text-[#14284B]">
                         <span className="text-xs uppercase font-bold tracking-widest block mb-1 text-slate-500 text-center">Eure Reihenfolge</span>
                         {Array.isArray(player.currentAnswer) ? (
                           <>
                             <p className="text-center text-sm text-slate-500 mb-3">{countOrderCorrect(q, player.currentAnswer)} von {getOrderItems(q).length} richtig platziert – vergleicht mit dem Beamer!</p>
                             {player.currentAnswer.map((itemIdx, pos) => {
                                 const ok = itemIdx === pos;
                                 return (
                                   <div key={pos} className={`flex items-center gap-2 py-2 px-2 rounded-xl text-sm mb-1 ${ok ? 'bg-emerald-50' : 'bg-red-50'}`}>
                                     <span className="w-6 font-black text-slate-400">{pos + 1}.</span>
                                     <span className="flex-1 font-semibold">{getOrderItems(q)[itemIdx]}</span>
                                     {ok ? <span className="text-emerald-600 font-black">✓</span> : <span className="text-red-600 font-bold text-xs text-right whitespace-nowrap">✗ gehört auf {itemIdx + 1}.</span>}
                                   </div>
                                 );
                             })}
                           </>
                         ) : <p className="text-center text-sm text-slate-500">Keine Reihenfolge abgegeben.</p>}
                     </div>
                 )}

                 {q.type !== 'geo' && q.correctValue && (
                     <div className="mt-6">
                         <span className="text-xs uppercase font-bold tracking-widest opacity-70 block mb-2 text-slate-500">Richtige Lösung:</span>
                         <span className="text-2xl font-black bg-[#FFFBF3] px-6 py-3 rounded-xl shadow-sm border border-slate-200 inline-block text-[#0E1D38]">
                             {q.type === 'multiple' ? q.options[q.correctIndex] : q.correctValue}
                         </span>
                     </div>
                 )}
             </div>

             {(q.note || q.noteImg) && (
                 <div className="bg-blue-50 border border-blue-200 p-6 rounded-3xl text-left shadow-sm">
                     <span className="text-xs uppercase font-bold tracking-widest text-blue-500 block mb-2">💡 Schon gewusst?</span>
                     {q.noteImg && <QuizImage src={q.noteImg} className="w-full max-h-56 object-contain rounded-xl bg-white mb-3" placeholderClassName="w-full h-32 rounded-xl bg-slate-100 animate-pulse mb-3" />}
                     {q.note && <p className="text-[#14284B] text-sm leading-relaxed whitespace-pre-line">{q.note}</p>}
                 </div>
             )}
         </div>
      )}
    </div>
  );
}
