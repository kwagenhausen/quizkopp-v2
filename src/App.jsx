import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, increment, onSnapshot, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { LogOut, Maximize, Mic, Trophy, Volume2, VolumeX } from 'lucide-react';
import { auth, db } from './firebase';
import { TEAM_STYLES, cleanupOldData, deleteRoomWithPlayers, generateRoomCode, getOrderPoints, getSortedTeams, getTeamId, getTeamStyleIndex, getJokerScope, getRoundIdx, isAnswerCorrect, isInfoItem, toggleFullscreen, usedJokerAt } from './lib/helpers';
import { Sound } from './lib/sound';
import { applySwarmDelta, computeSwarmResult } from './lib/swarm';
import { JoinCodeBadge, ScoreAdjustModal } from './components/ScoreAdjust';
import { MaybeBeamerFit } from './components/BeamerFit';
import { JumpModal } from './components/JumpPanel';
import { PlayerManageModal } from './components/PlayerManage';
import { buildRun, logElapsedFields } from './lib/timing';
import { getStopSec, getZoomPoints, isZoomStop } from './lib/zoomStop';
import { AdminLogin, AdminPanel, Library, LoginView } from './views/AdminViews';
import { HostSetup } from './views/Editor';
import { HostDashboard } from './views/HostDashboard';
import { ObserverDashboard } from './views/ObserverDashboard';
import { PlayerDashboard } from './views/PlayerDashboard';

// --- HAUPT-APP ---
export default function App() {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null); 
  const [loading, setLoading] = useState(true);
  const [activeRoomRaw, setActiveRoom] = useState(null);
  const [roomMissing, setRoomMissing] = useState(false);
  const [roomPlayers, setRoomPlayers] = useState([]);
  const [currentRoomCode, setCurrentRoomCode] = useState('');
  const [adminAuth, setAdminAuth] = useState(false);
  
  const [editingQuiz, setEditingQuiz] = useState(null); 
  const [showScoreAdjust, setShowScoreAdjust] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [moderatorMode, setModeratorMode] = useState(() => { try { return localStorage.getItem('quizkopp-moderator') === 'on'; } catch (e) { return false; } });
  const toggleModerator = () => {
    const next = !moderatorMode;
    setModeratorMode(next);
    try { localStorage.setItem('quizkopp-moderator', next ? 'on' : 'off'); } catch (e) {}
  };
  const [soundOn, setSoundOn] = useState(() => { try { return localStorage.getItem('quizkopp-sound') !== 'off'; } catch (e) { return true; } });
  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    try { localStorage.setItem('quizkopp-sound', next ? 'on' : 'off'); } catch (e) {}
    if (next) { Sound.unlock(); Sound.pop(); }
  };

  // Anmeldung: Spieler sind anonym. Du als Admin meldest dich mit E-Mail & Passwort an
  // und bleibst auf deinem Gerät angemeldet, bis du dich abmeldest.
  useEffect(() => {
    return onAuthStateChanged(auth, u => {
      if (!u) { signInAnonymously(auth).catch(err => { console.error(err); setLoading(false); }); return; }
      setUser(u);
      setLoading(false);
      if (!u.isAnonymous) setAdminAuth(a => (a === false || a === 'login' ? true : a));
    });
  }, []);

  const adminLogin = async (email, password) => {
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setAdminAuth(true);
      return null;
    } catch (err) {
      const code = err?.code || '';
      if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found') || code.includes('invalid-email')) return 'E-Mail oder Passwort stimmt nicht.';
      if (code.includes('too-many-requests')) return 'Zu viele Versuche – bitte kurz warten.';
      if (code.includes('operation-not-allowed')) return 'E-Mail-Login ist in Firebase noch nicht aktiviert.';
      if (code.includes('network')) return 'Keine Verbindung – bitte Internet prüfen.';
      return 'Login fehlgeschlagen: ' + (code || err?.message || 'unbekannter Fehler');
    }
  };
  const adminLogout = async () => {
    setAdminAuth(false); setRole(null); setCurrentRoomCode('');
    await signOut(auth); // danach automatisch wieder anonym (wie die Spieler)
  };

  // Nur den aktuellen Raum und seine Spieler laden – nicht mehr alle Räume & Spieler, die es je gab
  useEffect(() => {
    if (!user || !currentRoomCode) { setActiveRoom(null); setRoomPlayers([]); setRoomMissing(false); return; }
    let seen = false;
    const unsubR = onSnapshot(doc(db, 'rooms', currentRoomCode), snap => {
      if (snap.exists()) { seen = true; setRoomMissing(false); setActiveRoom({ id: snap.id, ...snap.data() }); }
      else { setActiveRoom(null); if (seen) setRoomMissing(true); }
    });
    const unsubP = onSnapshot(query(collection(db, 'players'), where('roomCode', '==', currentRoomCode)), s => setRoomPlayers(s.docs.map(d => ({ id: d.id, ...d.data() }))));
    return () => { unsubR(); unsubP(); };
  }, [user, currentRoomCode]);

  const allPlayers = [...roomPlayers].sort((a,b) => b.score - a.score);
  // 🚪 Rausgenommene Spieler spielen nicht mehr mit – ihre Punkte bleiben aber im Ranking (über room._out)
  const players = allPlayers.filter(p => !p.kicked);
  const outPlayers = allPlayers.filter(p => p.kicked);
  const activeRoom = activeRoomRaw ? { ...activeRoomRaw, _out: outPlayers } : activeRoomRaw;
  const myProfile = roomPlayers.find(p => p.id === user?.uid);
  const [showPlayers, setShowPlayers] = useState(false);

  const roomExists = async (code) => (await getDoc(doc(db, 'rooms', code))).exists();
  const leaveRoom = () => { setRole(null); setCurrentRoomCode(''); setRoomMissing(false); };

  useEffect(() => {
    let interval;
    if (role === 'host' && activeRoom?.status === 'active' && activeRoom?.timeLeft > 0 && !activeRoom?.buzzerWinner && !activeRoom?.timerPaused) {
      interval = setInterval(async () => {
        const newTime = activeRoom.timeLeft - 1;
        await updateDoc(doc(db, 'rooms', currentRoomCode), { timeLeft: newTime });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [role, activeRoom?.status, activeRoom?.timeLeft, activeRoom?.buzzerWinner, activeRoom?.timerPaused]);

  const createRoom = async (questions, allowJokers = true, meta = {}) => {
    const code = generateRoomCode();
    const startIndex = Math.min(Math.max(0, meta.startIndex || 0), questions.length - 1);
    await setDoc(doc(db, 'rooms', code), {
      hostId: user.uid, status: 'lobby', currentQuestionIndex: startIndex, currentStepIndex: 0, questions,
      timeLeft: questions[startIndex].timer || 0, isTest: !!meta.isTest, buzzerWinner: null, buzzerLockedOut: [], teamScores: {}, allowJokers: allowJokers, createdAt: Date.now(),
      templateId: meta.templateId || null, timeLog: {}, sidebarMode: meta.sidebarMode || 'total'
    });
    setCurrentRoomCode(code); setRole('host');
    cleanupOldData(code); // im Hintergrund
  };

  const manualCorrect = async (pId, basePointsToAward) => {
    const p = players.find(x => x.id === pId);
    const pUsedJoker = usedJokerAt(p, activeRoom.currentQuestionIndex);
    const multiplier = pUsedJoker ? 2 : 1;
    const finalPoints = basePointsToAward * multiplier;

    const oldAwarded = p.currentAwardedPoints || 0;
    const newScore = p.score - oldAwarded + finalPoints;

    await updateDoc(doc(db, 'players', pId), { 
        score: newScore, 
        corrected: true, 
        wasCorrect: finalPoints > 0,
        currentAwardedPoints: finalPoints,
        [`awarded.${activeRoom.currentQuestionIndex}`]: finalPoints // merken, damit "Zurück" keine Punkte doppelt vergibt
    });
  };

  // Einen Schritt zurück – ohne neu zu werten: Fragen erscheinen wieder aufgelöst, Antworten & Punkte werden wiederhergestellt
  // --- Weiter (oder Sprung nach vorne / zu einer noch nicht gespielten Folie) ---
  const advance = async (targetIdx) => {
    const jump = targetIdx !== undefined && targetIdx !== null;
    const last = !jump && activeRoom.currentQuestionIndex >= activeRoom.questions.length -1;
    const nextIdx = jump ? targetIdx : activeRoom.currentQuestionIndex + 1;
    const curQ = activeRoom.questions[activeRoom.currentQuestionIndex];
    const batch = writeBatch(db);
    for(const p of players) {
      batch.update(doc(db,'players',p.id),{currentAnswer:null, corrected:false, wasCorrect:null, currentAwardedPoints:0, isBullseye: false, stepLockedIn: null});
    }
    const elapsed = logElapsedFields(activeRoom);
    // Neue Runde: Punktestand merken – daraus ergibt sich die Rangliste „nur diese Runde“
    const nextQ = activeRoom.questions[nextIdx];
    const roundSnap = !last && nextQ?.type === 'round' && !(activeRoom.roundTotals || {})[nextIdx]
      ? { [`roundTotals.${nextIdx}`]: Object.fromEntries(getSortedTeams(players, activeRoom).map(t => [t.name, t.totalScore])) } : {};
    batch.update(doc(db,'rooms',currentRoomCode),{
      ...elapsed,
      ...roundSnap,
      status:last?'finished':'active',
      ...(jump ? { jumped: true } : {}),
      currentQuestionIndex:last?activeRoom.currentQuestionIndex:nextIdx,
      currentStepIndex: 0,
      slideStep: 0,
      regattaPhase: null,
      regattaRaceId: null,
      questPhase: null,
      glasenPhase: null,
      arcadePhase: null,
      timeLeft:activeRoom.questions[nextIdx]?.timer || 0, 
      buzzerWinner: null, 
      buzzerReaction: null,
      buzzerLockedOut: [],
      geoStage: null,
      timerPaused: false,
      ...(last ? { podiumStep: 0 } : {}),
      // Stand beim Zwischenstand merken – der nächste Zwischenstand animiert von hier aus
      ...(curQ?.type === 'break' || (curQ?.type === 'roundEnd' && curQ.endTotal) ? { lastRanking: getSortedTeams(players, activeRoom).map(t => ({ name: t.name, score: t.totalScore })) } : {})
    });
    await batch.commit();
    if (last) {
      const key = `timeLog.${activeRoom.currentQuestionIndex}`;
      saveRunToTemplate(activeRoom, { ...(activeRoom.timeLog || {}), ...(elapsed[key] !== undefined ? { [activeRoom.currentQuestionIndex]: elapsed[key] } : {}) });
    }
  };

  // Springen zu einer beliebigen Folie: schon gespielte Folien öffnen aufgelöst (wie „Zurück“), alle anderen frisch
  const jumpTo = async (idx) => {
    if (!activeRoom || idx === activeRoom.currentQuestionIndex || idx < 0 || idx >= activeRoom.questions.length) return;
    if (idx < activeRoom.currentQuestionIndex && (activeRoom.timeLog?.[idx] || 0) > 0) return goPrev(idx);
    return advance(idx);
  };

  const goPrev = async (targetIdx) => {
    const r = activeRoom;
    if (!r) return;
    const roomRef = doc(db, 'rooms', currentRoomCode);
    if (r.status === 'finished') {
      const cur = r.questions[r.currentQuestionIndex];
      await updateDoc(roomRef, { status: isInfoItem(cur) ? 'active' : 'revealed', podiumStep: 0 });
      return;
    }
    const prevIdx = targetIdx !== undefined && targetIdx !== null && typeof targetIdx === 'number' ? targetIdx : r.currentQuestionIndex - 1;
    if (prevIdx < 0) return;
    const jumped = prevIdx !== r.currentQuestionIndex - 1;
    const pq = r.questions[prevIdx];
    const info = isInfoItem(pq);
    const batch = writeBatch(db);
    for (const p of players) {
      const awarded = p.awarded?.[prevIdx];
      batch.update(doc(db, 'players', p.id), {
        currentAnswer: info ? null : (p.answers?.[prevIdx] ?? null),
        corrected: !info && awarded !== undefined,
        wasCorrect: info || awarded === undefined ? null : awarded > 0,
        currentAwardedPoints: awarded ?? 0,
        isBullseye: false,
        stepLockedIn: null
      });
    }
    batch.update(roomRef, {
      ...logElapsedFields(r),
      ...(jumped ? { jumped: true } : {}),
      currentQuestionIndex: prevIdx,
      status: info ? 'active' : 'revealed',
      currentStepIndex: pq.type === 'step' ? Math.max(0, (pq.steps || []).length - 1) : 0,
      timeLeft: 0,
      timerPaused: false,
      slideStep: 99, // beim Zurückgehen sind alle Punkte schon aufgedeckt
      regattaPhase: null,
      regattaRaceId: null,
      questPhase: null,
      glasenPhase: null,
      arcadePhase: null,
      buzzerWinner: null,
      buzzerReaction: null,
      buzzerLockedOut: [],
      geoStage: pq.type === 'geo' ? 'target' : null
    });
    await batch.commit();
  };

  // --- Echte Dauer des Quizabends in der Vorlage speichern (für die Zeitschätzung) ---
  const saveRunToTemplate = async (room, timeLog) => {
    try {
      if (!room.templateId || room.runSaved || room.jumped || room.isTest) return; // Tests & Sprünge verfälschen die Zeiten
      const realPlayers = players.filter(p => !String(p.id).startsWith('demo_'));
      const teams = new Set(realPlayers.map(getTeamId)).size;
      if (!teams) return; // reiner Test mit dem Simulator
      const { run, learn } = buildRun(room, timeLog, teams);
      if (run.total < 10 * 60) return; // kürzer als 10 Minuten = Probedurchlauf
      await updateDoc(doc(db, 'rooms', room.id), { runSaved: true });
      const ref = doc(db, 'quiz_templates', room.templateId);
      const snap = await getDoc(ref);
      if (snap.exists()) await updateDoc(ref, { runs: [...(snap.data().runs || []), run].slice(-5) });
      const types = {};
      Object.entries(learn).forEach(([t, x]) => { types[t] = { a: increment(x.a), e: increment(x.e), n: increment(x.n) }; });
      await setDoc(doc(db, 'quiz_templates', '_timing_stats'), { types }, { merge: true });
    } catch (e) { console.error('Zeiten nicht gespeichert', e); }
  };

  const handleBuzzerWrongContinue = async () => {
    const pId = activeRoom.buzzerWinner;
    const buzzingPlayer = players.find(p => p.id === pId);
    if (!buzzingPlayer) return;

    const buzzingTeamId = buzzingPlayer.team && buzzingPlayer.team.trim() !== "" ? buzzingPlayer.team.trim() : buzzingPlayer.name;
    const teamMemberIds = players.filter(p => {
        const tId = p.team && p.team.trim() !== "" ? p.team.trim() : p.name;
        return tId === buzzingTeamId;
    }).map(p => p.id);

    const currentLockedOut = activeRoom.buzzerLockedOut || [];
    const newLockedOut = [...new Set([...currentLockedOut, ...teamMemberIds])];

    await updateDoc(doc(db, 'rooms', currentRoomCode), {
        buzzerWinner: null,
        buzzerReaction: null,
        buzzerLockedOut: newLockedOut
    });
  };

  const handleBuzzerHost = async (isCorrect) => {
    const pId = activeRoom.buzzerWinner;
    const batch = writeBatch(db);
    
    const buzzingPlayer = players.find(p => p.id === pId);
    const buzzingTeamId = buzzingPlayer && buzzingPlayer.team && buzzingPlayer.team.trim() !== "" ? buzzingPlayer.team.trim() : buzzingPlayer?.name;

    for (const player of players) {
      const playerTeamId = player.team && player.team.trim() !== "" ? player.team.trim() : player.name;
      const pUsedJoker = usedJokerAt(player, activeRoom.currentQuestionIndex);
      const winPts = pUsedJoker ? 2 : 1;

      if (isCorrect) {
        const isWinner = player.id === pId;
        batch.update(doc(db, 'players', player.id), { 
            score: isWinner ? player.score + winPts : player.score, 
            wasCorrect: isWinner,
            ...(isWinner ? {[`answers.${activeRoom.currentQuestionIndex}`]: true} : {})
        });
      } else {
        const isOtherTeam = playerTeamId !== buzzingTeamId;
        batch.update(doc(db, 'players', player.id), { 
            score: isOtherTeam ? player.score + 1 : player.score, 
            wasCorrect: isOtherTeam,
            ...(isOtherTeam ? {[`answers.${activeRoom.currentQuestionIndex}`]: true} : {})
        });
      }
    }
    
    batch.update(doc(db, 'rooms', currentRoomCode), { status: 'revealed' });
    await batch.commit();
  };

  const revealAnswer = async (liveEstValue = null) => {
    if(!activeRoom) return;
    const questionsCopy = [...activeRoom.questions];
    const q = questionsCopy[activeRoom.currentQuestionIndex];
    const batch = writeBatch(db);

    if (q.type === 'estimation') {
      const finalValue = liveEstValue !== null ? liveEstValue : q.correctValue;
      const parsedFinal = parseFloat(String(finalValue).replace(',', '.'));
      
      if (finalValue === "" || isNaN(parsedFinal)) {
          alert("Bitte trage eine gültige Zahl als Lösung ein (z.B. nach dem Wiegen)!");
          return; 
      }
      q.correctValue = String(parsedFinal);
      batch.update(doc(db, 'rooms', currentRoomCode), { questions: questionsCopy });
    }

    if (q.type === 'multiple') {
      for (const p of players) {
        const hasAnswered = p.currentAnswer !== null && p.currentAnswer !== undefined && p.currentAnswer !== "";
        const isCorrect = hasAnswered && (p.currentAnswer == q.correctIndex);
        
        const pUsedJoker = usedJokerAt(p, activeRoom.currentQuestionIndex);
        const pts = pUsedJoker ? 2 : 1;

        batch.update(doc(db, 'players', p.id), { score: isCorrect ? p.score + pts : p.score, wasCorrect: isCorrect });
      }
    } else if (q.type === 'estimation') {
      const validPlayers = players.filter(p => p.currentAnswer !== null && p.currentAnswer !== undefined && p.currentAnswer !== "");
      if (validPlayers.length > 0) {
        const target = parseFloat(String(q.correctValue).replace(',', '.'));
        const teams = {};
        for (const p of validPlayers) {
          const tId = p.team && p.team.trim() !== "" ? p.team.trim() : p.name;
          if (!teams[tId]) teams[tId] = { sum: 0, count: 0 };
          teams[tId].sum += parseFloat(String(p.currentAnswer).replace(',', '.'));
          teams[tId].count++;
        }
        let minDiff = Infinity;
        const teamDiffs = {};
        for (const tId in teams) {
          const avg = teams[tId].sum / teams[tId].count;
          const diff = Math.abs(avg - target);
          teamDiffs[tId] = diff;
          if (diff < minDiff) minDiff = diff;
        }
        
        const isBullseye = minDiff < 0.0001; 
        const basePts = isBullseye ? 2 : 1; 

        const winningTeams = Object.keys(teamDiffs).filter(tId => teamDiffs[tId] === minDiff);
        const newTeamScores = { ...(activeRoom.teamScores || {}) };
        
        winningTeams.forEach(tId => {
            const teamUsedJoker = validPlayers.some(p => {
                const ptId = p.team && p.team.trim() !== "" ? p.team.trim() : p.name;
                return ptId === tId && usedJokerAt(p, activeRoom.currentQuestionIndex);
            });
            
            const finalPts = teamUsedJoker ? basePts * 2 : basePts;
            newTeamScores[tId] = (newTeamScores[tId] || 0) + finalPts;
        });
        
        batch.update(doc(db, 'rooms', currentRoomCode), { teamScores: newTeamScores });

        for (const p of players) {
          const hasAnswered = p.currentAnswer !== null && p.currentAnswer !== undefined && p.currentAnswer !== "";
          const tId = p.team && p.team.trim() !== "" ? p.team.trim() : p.name;
          const isCorrect = hasAnswered && winningTeams.includes(tId);
          batch.update(doc(db, 'players', p.id), { 
              wasCorrect: isCorrect,
              isBullseye: isCorrect && isBullseye
          });
        }
      } else {
         for (const p of players) batch.update(doc(db, 'players', p.id), { wasCorrect: false });
      }
    } else if (q.type === 'swarm') {
      const idx = activeRoom.currentQuestionIndex;
      const merges = activeRoom.swarmMerges?.[idx] || {};
      const { teamPoints } = computeSwarmResult(q, players, merges, idx);
      const oldPoints = activeRoom.swarmAwarded?.[idx] || {};
      batch.update(doc(db, 'rooms', currentRoomCode), { teamScores: applySwarmDelta(activeRoom.teamScores, oldPoints, teamPoints), [`swarmAwarded.${idx}`]: teamPoints });
      for (const p of players) batch.update(doc(db, 'players', p.id), { wasCorrect: (teamPoints[getTeamId(p)] || 0) > 0 });
    } else if (q.type === 'geo') {
      for (const p of players) batch.update(doc(db, 'players', p.id), { wasCorrect: false });
    } else if (isZoomStop(q)) {
      // Bild-Zoom (Stopp): richtige Antwort → Punkte nach Stopp-Zeit; du kannst danach noch einzeln korrigieren
      const idx = activeRoom.currentQuestionIndex;
      for (const p of players) {
        const ans = p.currentAnswer;
        const ok = ans && ans !== '–' && isAnswerCorrect(ans, q.correctValue || '');
        const base = ok ? getZoomPoints(q, getStopSec(p, idx)) : 0;
        const pts = base * (usedJokerAt(p, idx) ? 2 : 1);
        const old = p.awarded?.[idx];
        const scoreNow = (p.score || 0) - (old !== undefined ? old : 0) + pts;
        batch.update(doc(db, 'players', p.id), { score: scoreNow, wasCorrect: pts > 0, corrected: true, currentAwardedPoints: pts, [`awarded.${idx}`]: pts });
      }
    } else if (q.type === 'order') {
      for (const p of players) {
        const ans = Array.isArray(p.currentAnswer) ? p.currentAnswer : null;
        const base = ans ? getOrderPoints(q, ans) : 0;
        const pts = base * (usedJokerAt(p, activeRoom.currentQuestionIndex) ? 2 : 1);
        batch.update(doc(db, 'players', p.id), { score: p.score + pts, wasCorrect: pts > 0, currentAwardedPoints: pts, [`awarded.${activeRoom.currentQuestionIndex}`]: pts });
      }
    }
    
    // Geo: Schritt 1 zeigt nur die Tipps aller Spieler, das Ziel kommt im zweiten Schritt
    batch.update(doc(db, 'rooms', currentRoomCode), { status: 'revealed', ...(q.type === 'geo' ? { geoStage: 'pins' } : {}) });
    await batch.commit();
  };

  if (loading) return <div className="min-h-screen bg-[#F4E9D4] flex items-center justify-center text-[#14284B] font-bold">Lade Quizkopp...</div>;

  const isSpecialView = role === 'beamer' || role === 'observer';

  return (
    <div className="min-h-screen bg-[#F4E9D4] text-[#14284B] font-sans">
      <BrandStyles />
      <header className="bg-[#F8EFDF] border-b border-[#E6D6B8] px-4 py-3 sticky top-0 z-10">
        <div className={(role === 'host' || role === 'beamer' || role === 'setup') ? "w-full max-w-[1920px] mx-auto px-4 flex justify-between items-center" : "max-w-4xl mx-auto flex justify-between items-center"}>
          <div className="flex items-center gap-3">
              <div>
                <div className="text-2xl leading-none text-[#14284B]" style={{ fontFamily: "'DM Serif Display', serif" }}>
                  Der Quizkopp
                  {role === 'beamer' && <span className="text-[#8C7A55] text-base ml-2" style={{ fontFamily: "'Nunito', sans-serif" }}>| Beamer</span>}
                  {role === 'observer' && <span className="text-[#8C7A55] text-base ml-2" style={{ fontFamily: "'Nunito', sans-serif" }}>| Zuschauer</span>}
                </div>
                <div className="text-xs font-bold text-[#5B6B85] mt-0.5">Quizevents im Norden</div>
              </div>
              <span className="w-10 h-10 rounded-full bg-[#D4A12A] flex items-center justify-center flex-shrink-0">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#14284B" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="5" r="2"/><path d="M12 7v14M5 12H3a9 9 0 0 0 18 0h-2M8 10h8"/></svg>
              </span>
          </div>
          <div className="flex items-center gap-4">
          {role === 'host' && activeRoom && activeRoom.isTest && <span className="text-xs font-black text-amber-700 bg-amber-100 px-2 py-1 rounded-full" title="Testraum – Zeiten werden nicht gespeichert">🧪 TEST</span>}
          {role === 'host' && activeRoom && <button onClick={() => setShowJump(true)} className="flex items-center gap-1 text-sm font-bold px-3 py-1 rounded-full text-slate-400 hover:text-[#2B4470] transition-colors" title="Zu einer beliebigen Folie springen">⤵︎ <span className="hidden md:inline">Springen</span></button>}
          {role === 'host' && activeRoom && <button onClick={() => setShowPlayers(true)} className="flex items-center gap-1 text-sm font-bold px-3 py-1 rounded-full text-slate-400 hover:text-[#2B4470] transition-colors" title="Spieler verwalten – wer nicht mehr mitspielt, rausnehmen">👥 <span className="hidden md:inline">Spieler</span>{outPlayers.length > 0 && <span className="text-xs text-red-500">·{outPlayers.length}🚪</span>}</button>}
          {role === 'host' && activeRoom && activeRoom.status !== 'lobby' && <button onClick={() => setShowScoreAdjust(true)} className="flex items-center gap-1 text-sm font-bold px-3 py-1 rounded-full text-slate-400 hover:text-[#2B4470] transition-colors" title="Punkte anpassen – Kulanz, Nachzügler, Internet-Aussetzer">✏️ <span className="hidden md:inline">Punkte</span></button>}
          {role === 'host' && <button onClick={toggleModerator} className={`flex items-center gap-1 text-sm font-bold px-3 py-1 rounded-full transition-colors ${moderatorMode ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-[#2B4470]'}`} title="Moderatoren-Ansicht: Lösung, Notizen & Vorschau – der Beamer läuft in einem eigenen Fenster"><Mic size={18}/> <span className="hidden md:inline">{moderatorMode ? 'Moderation an' : 'Moderation'}</span></button>}
          {(role === 'host' || role === 'beamer') && <button onClick={toggleSound} className="text-slate-400 hover:text-[#2B4470] transition-colors" title={soundOn ? 'Sound ausschalten' : 'Sound einschalten'}>{soundOn ? <Volume2 size={20}/> : <VolumeX size={20}/>}</button>}
          {(role === 'host' || role === 'beamer') && <button onClick={toggleFullscreen} className="text-slate-400 hover:text-[#2B4470] transition-colors" title="Vollbild an/aus"><Maximize size={20}/></button>}
          {role && <button onClick={() => {
            if (role === 'host' && currentRoomCode) { if (!window.confirm('Quiz wirklich beenden? Der Raum wird für alle geschlossen.')) return; deleteRoomWithPlayers(currentRoomCode).catch(console.error); }
            else if (role === 'player' && activeRoom && !window.confirm('Wirklich das Quiz verlassen?\n\nIhr landet auf der Startseite und müsst mit dem Raumcode neu beitreten.')) return;
            leaveRoom(); }} className="text-slate-400 hover:text-red-500 transition-colors" title={role === 'player' ? 'Quiz verlassen' : 'Beenden'}><LogOut size={20}/></button>}
          </div>
        </div>
      </header>

      <main className={(role === 'host' || role === 'beamer') ? "w-full max-w-[1920px] mx-auto p-4 lg:p-8 relative" : role === 'setup' ? "w-full max-w-7xl mx-auto p-4 lg:p-8 relative" : "max-w-4xl mx-auto p-4 py-8 relative"}>
        {!role && !adminAuth && <LoginView onJoin={async (c, n, t, styleIdx) => {
            const roomCode = c.toUpperCase();
            const playerName = n.trim();
            if(!(await roomExists(roomCode))) return alert("Raum nicht gefunden!");
            
            const sameRoom = await getDocs(query(collection(db, 'players'), where('roomCode', '==', roomCode)));
            const roomPlayers = sameRoom.docs.map(d => ({ id: d.id, ...d.data() }));
            const existingPlayer = roomPlayers.find(p => (p.name || '').toLowerCase() === playerName.toLowerCase());
            // Tritt man einem bestehenden Team bei, übernimmt man dessen Tier – sonst das gewählte
            const teamName = (t || '').trim();
            const teamMate = teamName && roomPlayers.find(p => (p.team || '').trim() === teamName && p.id !== existingPlayer?.id);
            let teamStyle = teamMate ? getTeamStyleIndex(teamName, roomPlayers) : (Number.isInteger(styleIdx) ? styleIdx : null);
            // Letzte Prüfung beim Beitreten: hat ein anderes Team das Symbol gerade eben genommen? → nächstes freies
            if (!teamMate && teamStyle !== null) {
              const myTeamId = teamName || playerName;
              const others = roomPlayers.filter(p => p.id !== existingPlayer?.id && getTeamId(p) !== myTeamId);
              const usedByOthers = new Set([...new Set(others.map(p => getTeamId(p)))].map(id => getTeamStyleIndex(id, others)));
              if (usedByOthers.has(teamStyle)) {
                const free = TEAM_STYLES.findIndex((_, i) => !usedByOthers.has(i));
                if (free !== -1) { teamStyle = free; alert(`Das Symbol war gerade schon vergeben – ihr bekommt ${TEAM_STYLES[free].emoji} ${TEAM_STYLES[free].name}.`); }
              }
            }
            
            if (existingPlayer) {
                if (existingPlayer.id !== user.uid) {
                    const { id, ...oldData } = existingPlayer; 
                    await deleteDoc(doc(db, 'players', existingPlayer.id));
                    await setDoc(doc(db, 'players', user.uid), { ...oldData, team: t, teamStyle });
                } else {
                    await updateDoc(doc(db, 'players', user.uid), { team: t, teamStyle });
                }
            } else {
                await setDoc(doc(db,'players',user.uid),{name:playerName, team:t, teamStyle, roomCode:roomCode, score:0, currentAnswer:null, answers:{}, jokerUsed: false, jokerQuestion: null, isBullseye: false, stepLockedIn: null});
            }
            setCurrentRoomCode(roomCode); setRole('player');
        }} onAdmin={() => setAdminAuth('login')} onJoinBeamer={async (c) => {
            const roomCode = c.toUpperCase();
            if(!(await roomExists(roomCode))) return alert("Raum nicht gefunden!");
            setCurrentRoomCode(roomCode); setRole('beamer');
        }} onJoinObserver={async (c) => {
            const roomCode = c.toUpperCase();
            if(!(await roomExists(roomCode))) return alert("Raum nicht gefunden!");
            setCurrentRoomCode(roomCode); setRole('observer');
        }} />}

        {adminAuth === 'login' && <AdminLogin onLogin={adminLogin} onBack={() => setAdminAuth(false)}/>}
        
        {adminAuth === true && !role && <AdminPanel onNew={() => { setEditingQuiz(null); setRole('setup'); }} onLib={() => setRole('lib')} onLogout={adminLogout} email={user?.email}/>}
        
        {role === 'setup' && <HostSetup onCreate={createRoom} onBack={() => setRole(null)} db={db} initialQuiz={editingQuiz} />}
        
        {role === 'lib' && <Library onSelect={x => createRoom(x.questions, x.allowJokers, { templateId: x.id, sidebarMode: x.sidebarMode })} onEdit={quiz => { setEditingQuiz(quiz); setRole('setup'); }} onBack={() => setRole(null)} db={db}/>}

        {(role === 'host' || role === 'beamer') && activeRoom && <MaybeBeamerFit on={role === 'beamer'} deps={[activeRoom.currentQuestionIndex, activeRoom.status]}><HostDashboard room={activeRoom} players={players} isBeamer={role === 'beamer'} onReveal={revealAnswer} onNext={() => advance()} onPrev={() => goPrev()} soundOn={soundOn && !(role === 'host' && moderatorMode)} moderatorMode={moderatorMode} onCorrect={manualCorrect} onBuzzerCorrect={handleBuzzerHost} onBuzzerWrongContinue={handleBuzzerWrongContinue} db={db}/></MaybeBeamerFit>}

        {role === 'player' && activeRoom && myProfile?.kicked && (
          <div className="text-center py-14 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto text-[#14284B] px-6">
            <div className="text-6xl mb-5">🚪</div>
            <h2 className="text-2xl font-bold mb-2">Du bist nicht mehr im Spiel</h2>
            <p className="text-slate-500">Der Quizmaster hat dich aus dieser Runde genommen. Eure bisherigen Punkte bleiben im Ranking. Falls das ein Versehen war, sag kurz am Tresen Bescheid.</p>
          </div>
        )}
        {role === 'player' && activeRoom && !myProfile?.kicked && <PlayerDashboard room={activeRoom} player={myProfile} players={players} onZoomStop={async sec => {
            await updateDoc(doc(db, 'players', user.uid), { [`zoomStops.${activeRoom.currentQuestionIndex}`]: sec });
        }} onAnswer={async v => {
            await updateDoc(doc(db,'players',user.uid),{
                currentAnswer:v,
                [`answers.${activeRoom.currentQuestionIndex}`]:v,
                stepLockedIn: activeRoom.currentStepIndex || 0
            });
        }} onUseJoker={async (scope) => {
            const curQ = activeRoom.questions?.[activeRoom.currentQuestionIndex];
            const answered = myProfile && myProfile.currentAnswer !== null && myProfile.currentAnswer !== undefined && myProfile.currentAnswer !== '';
            if (curQ?.type === 'step' && answered) { alert('Beim Stufenrätsel könnt ihr den Joker nur vor dem Einloggen setzen.'); return; }
            if(window.confirm(scope === 'quiz' ? "Joker jetzt setzen? Er gilt nur EINMAL pro Quiz." : "Joker auf diese Frage setzen? Ihr habt nur einen pro Runde.")) {
                const idx = activeRoom.currentQuestionIndex;
                await updateDoc(doc(db, 'players', user.uid), { jokerUsed: true, jokerQuestion: idx, [`jokers.${scope || 'quiz'}`]: idx });
            }
        }} onBuzz={async (reactionTime) => {
            if(!activeRoom.buzzerWinner && !(activeRoom.buzzerLockedOut || []).includes(user.uid)) {
              await updateDoc(doc(db,'rooms',currentRoomCode),{buzzerWinner: user.uid, buzzerWinnerName: myProfile.name, buzzerReaction: reactionTime});
            }
        }}/>}

        {role === 'observer' && activeRoom && <ObserverDashboard room={activeRoom} players={players} />}

        {role === 'host' && activeRoom && showJump && <JumpModal room={activeRoom} onJump={jumpTo} onClose={() => setShowJump(false)} />}
        {role === 'host' && activeRoom && showPlayers && <PlayerManageModal room={activeRoom} allPlayers={allPlayers} onClose={() => setShowPlayers(false)} />}
        {role === 'host' && activeRoom && showScoreAdjust && <ScoreAdjustModal room={activeRoom} players={players} onClose={() => setShowScoreAdjust(false)} />}
        {role === 'beamer' && activeRoom && activeRoom.showJoinCode && activeRoom.status !== 'lobby' && activeRoom.status !== 'finished' && <JoinCodeBadge code={activeRoom.id} />}

        {(role === 'player' || role === 'beamer' || role === 'observer') && roomMissing && (
          <div className="text-center py-16 bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto text-[#14284B]">
            <div className="text-6xl mb-6">👋</div>
            <h2 className="text-2xl font-bold mb-2">Das Quiz wurde beendet</h2>
            <p className="text-slate-500 mb-8">Danke fürs Mitspielen!</p>
            <button onClick={leaveRoom} className="bg-[#D4A12A] text-white px-8 py-3 rounded-xl font-bold shadow-md">Zur Startseite</button>
          </div>
        )}
      </main>
    </div>
  );
}

// --- MARKEN-STILE: Schriften & Quizkopp-Look für die ganze App ---
const BRAND_CSS = `
body { font-family: 'Nunito', system-ui, sans-serif; background: #F4E9D4; color: #14284B; }
h1, h2 { font-family: 'DM Serif Display', Georgia, serif; font-weight: 400 !important; letter-spacing: 0.005em; }
.font-mono { font-family: 'DM Serif Display', Georgia, serif !important; font-weight: 400 !important; letter-spacing: 0.03em; }
button.bg-emerald-500 { background-color: #D4A12A !important; color: #14284B !important; box-shadow: 0 5px 0 #B98A1C; }
button.bg-emerald-500:hover { background-color: #C8961F !important; }
.bg-\\[\\#D4A12A\\].text-white { color: #14284B !important; }
button.bg-\\[\\#D4A12A\\] { box-shadow: 0 5px 0 #B98A1C; }
button.bg-\\[\\#D4A12A\\]:active, button.bg-emerald-500:active { transform: translateY(3px); box-shadow: 0 2px 0 #B98A1C; }

/* Navy-Bühne für Fragen auf dem Beamer */
.qk-stage { background: #14284B !important; color: #F4E9D4; border-color: #0E1D38 !important; }
.qk-stage h2 { color: #FFFFFF; }
.qk-stage :is(.text-\\[\\#14284B\\], .text-\\[\\#0E1D38\\], .text-slate-600) { color: #F4E9D4 !important; }
.qk-stage :is(.text-slate-400, .text-slate-500, .text-\\[\\#8C7A55\\], .text-\\[\\#2B4470\\]) { color: #C9D3E3 !important; }
.qk-stage :is(.bg-slate-50, .bg-\\[\\#F8EFDF\\], .bg-\\[\\#F0E3C8\\]) { background-color: rgba(244,233,212,0.09) !important; }
.qk-stage :is(.border-\\[\\#E6D6B8\\], .border-\\[\\#EFE3CC\\], .border-\\[\\#DCC7A0\\]) { border-color: rgba(244,233,212,0.2) !important; }
/* Meer-Bühne */
.qk-stage.qk-sea { background: #2F6FA8 !important; border-color: #24578A !important; }
.qk-stage.qk-sea :is(.text-slate-400, .text-slate-500, .text-\\[\\#8C7A55\\], .text-\\[\\#2B4470\\]) { color: #E0EEF9 !important; }
/* dunkle Flächen auf der Bühne leicht aufhellen, damit sie sichtbar bleiben */
.qk-stage .bg-\\[\\#14284B\\] { background-color: rgba(244,233,212,0.14) !important; }
.qk-stage :is(.bg-\\[\\#FFFBF3\\], .bg-white, .bg-emerald-50, .bg-amber-50) .bg-\\[\\#14284B\\] { background-color: #14284B !important; }
/* helle Inseln auf der Bühne (Karten, Hinweise) behalten dunkle Schrift */
.qk-stage :is(.bg-\\[\\#FFFBF3\\], .bg-white, .bg-emerald-50, .bg-amber-50, .bg-red-50, .bg-yellow-50, .bg-orange-50, .bg-green-50, .bg-blue-50) { color: #14284B; }
.qk-stage :is(.bg-\\[\\#FFFBF3\\], .bg-white, .bg-emerald-50, .bg-amber-50, .bg-red-50, .bg-yellow-50, .bg-orange-50, .bg-green-50, .bg-blue-50) :is(.text-\\[\\#14284B\\], .text-\\[\\#0E1D38\\], .text-slate-600) { color: #14284B !important; }
.qk-stage :is(.bg-\\[\\#FFFBF3\\], .bg-white, .bg-emerald-50, .bg-amber-50, .bg-red-50, .bg-yellow-50, .bg-orange-50, .bg-green-50, .bg-blue-50) :is(.text-slate-400, .text-slate-500, .text-\\[\\#8C7A55\\]) { color: #64748B !important; }
.qk-stage :is(.bg-\\[\\#FFFBF3\\], .bg-white, .bg-emerald-50, .bg-amber-50, .bg-red-50, .bg-yellow-50, .bg-orange-50, .bg-green-50, .bg-blue-50) h2 { color: #14284B; }
.qk-stage :is(.bg-\\[\\#FFFBF3\\], .bg-white, .bg-emerald-50, .bg-amber-50, .bg-red-50, .bg-yellow-50, .bg-orange-50, .bg-green-50, .bg-blue-50):is(.text-\\[\\#14284B\\], .text-\\[\\#0E1D38\\], .text-slate-600) { color: #14284B !important; }
`;

function BrandStyles() {
  useEffect(() => {
    if (document.getElementById('qk-fonts')) return;
    const pre = document.createElement('link');
    pre.rel = 'preconnect'; pre.href = 'https://fonts.gstatic.com'; pre.crossOrigin = 'anonymous';
    const link = document.createElement('link');
    link.id = 'qk-fonts'; link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&family=Nunito:wght@400;600;700;800;900&display=swap';
    document.head.appendChild(pre);
    document.head.appendChild(link);
  }, []);
  return <style>{BRAND_CSS}</style>;
}
