import { collection, doc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { isFsImage } from './images';

// Luftlinien-Berechnung (Haversine)
export const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371; 
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon/2) * Math.sin(dLon/2); 
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)); 
  return R * c; 
};

// --- HELFER: FOLIEN & NUMMERIERUNG ---
export const GAME_TYPES = ['regatta', 'quest', 'glasen', 'flags', 'hering', 'seagull']; // Mini-Spiele mit eigenem Ablauf
export const isGameItem = (q) => GAME_TYPES.includes(q?.type);
export const isInfoItem = (q) => q?.type === 'break' || q?.type === 'slide' || q?.type === 'round' || q?.type === 'roundEnd' || isGameItem(q); // keine normalen Antworten

export const isSlideLike = (q) => q?.type === 'slide' || q?.type === 'round' || q?.type === 'roundEnd';

export const getRoundNumber = (questions, idx) => questions.slice(0, idx + 1).filter(q => q.type === 'round').length;

export const getQuestionNumber = (questions, idx) => questions.slice(0, idx + 1).filter(q => !isInfoItem(q)).length;

export const getQuestionTotal = (questions) => questions.filter(q => !isInfoItem(q)).length;

export const toggleFullscreen = () => {
  try {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  } catch (e) { console.log('Vollbild nicht möglich:', e); }
};

// --- ZAHLEN, DIE HOCHZÄHLEN ---
export const fmtPts = (n) => (Math.round(n * 2) / 2).toLocaleString('de-DE');

// --- SIEGERTREPPCHEN: Platz 3, 2, 1 nacheinander enthüllen ---
// Gleich viele Punkte = gleicher Platz (1, 1, 3 …). Aufs Treppchen kommen die Plätze 1–3,
// geteilte Plätze stehen gemeinsam auf einer Stufe.
export const getPodiumGroups = (teams) => {
  const groups = [];
  (teams || []).forEach(t => {
    const rank = t.rank || 1;
    if (rank > 3) return;
    let g = groups.find(x => x.rank === rank);
    if (!g) { g = { rank, teams: [] }; groups.push(g); }
    g.teams.push(t);
  });
  return groups.sort((a, b) => a.rank - b.rank).slice(0, 3);
};
export const getPodiumSize = (teams) => getPodiumGroups(teams).length;

// Wird dieser Platz schon gezeigt? (Enthüllt wird von der untersten Stufe nach oben)
export const isRankRevealed = (rank, teams, step) => {
  const groups = getPodiumGroups(teams);
  const g = groups.findIndex(x => x.rank === rank);
  if (g === -1) return true;
  return g >= groups.length - step;
};

export const vibrate = (pattern) => { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {} };

export const getMediaType = (url) => {
  if (!url) return 'none';
  if (isFsImage(url) || url.startsWith('data:image')) return 'image';
  const lowerUrl = url.toLowerCase();
  if (lowerUrl.includes('youtube.com') || lowerUrl.includes('youtu.be')) return 'youtube';
  if (lowerUrl.endsWith('.mp3') || lowerUrl.endsWith('.wav') || lowerUrl.endsWith('.m4a') || lowerUrl.endsWith('.ogg')) return 'audio';
  return 'image';
};

export const getYouTubeEmbedUrl = (url) => {
  try {
    let videoId = '';
    if (url.includes('youtu.be/')) {
        videoId = url.split('youtu.be/')[1].split(/[?#]/)[0];
    } else if (url.includes('youtube.com/watch')) {
        videoId = url.split('v=')[1].split('&')[0];
    } else if (url.includes('youtube.com/embed/')) {
        return url; 
    }
    return `https://www.youtube.com/embed/${videoId}?rel=0`;
  } catch (e) {
    return url;
  }
};

export const getSortedTeams = (players, room) => {
  if (!room || !players) return [];
  const teamsMap = {};
  // Rausgenommene Spieler (room._out, setzt App) behalten ihre Punkte – ihr Team landet ganz hinten
  const out = (room._out || []).filter(o => !players.some(p => p.id === o.id));
  const everyone = [...players, ...out];

  everyone.forEach(p => {
      const tId = p.team && p.team.trim() !== "" ? p.team.trim() : p.name;
      if (!teamsMap[tId]) {
          teamsMap[tId] = { name: tId, players: [], playerScoreSum: 0, estimationScore: room.teamScores?.[tId] || 0, activeCount: 0 };
      }
      if (!p.kicked) { teamsMap[tId].players.push(p); teamsMap[tId].activeCount++; }
      teamsMap[tId].playerScoreSum += p.score || 0;
  });

  Object.values(teamsMap).forEach(t => {
    t.totalScore = t.playerScoreSum + t.estimationScore; t.style = getTeamStyle(t.name, everyone);
    t.out = t.activeCount === 0;
    if (t.out) t.players = everyone.filter(p => (p.team && p.team.trim() !== "" ? p.team.trim() : p.name) === t.name);
  });
  const active = Object.values(teamsMap).filter(t => !t.out).sort((a,b) => b.totalScore - a.totalScore);
  const gone = Object.values(teamsMap).filter(t => t.out).sort((a,b) => b.totalScore - a.totalScore);
  active.forEach(t => { t.rank = 1 + active.filter(o => o.totalScore > t.totalScore + 1e-9).length; }); // geteilte Plätze
  gone.forEach(t => { t.rank = active.length + 1 + gone.filter(o => o.totalScore > t.totalScore + 1e-9).length; });
  return [...active, ...gone];
};

export const generateRoomCode = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let res = '';
  for (let i = 0; i < 4; i++) res += chars.charAt(Math.floor(Math.random() * chars.length));
  return res;
};

export const downloadCSV = (players, room) => {
  const sortedTeams = getSortedTeams(players, room);
  const headers = ["Team-Platz", "Team", "Team-Punkte Gesamt", "Spieler", "Spieler-Punkte (ohne Schätzen)"];
  
  room.questions.forEach((q, i) => {
      headers.push(q.type === 'break' ? `Pause: ${q.q.replace(/,/g, "")}` : q.type === 'slide' ? `Folie: ${(q.q || '').replace(/,/g, "")}` : q.type === 'round' ? `Runde: ${(q.q || '').replace(/,/g, "")}` : `F${i+1}: ${q.q.replace(/,/g, "")}`);
  });
  
  const rows = players.map(p => {
    const tId = p.team && p.team.trim() !== "" ? p.team.trim() : p.name;
    const myTeam = sortedTeams.find(t => t.name === tId);
    const teamRank = sortedTeams.findIndex(t => t.name === tId) + 1;

    const row = [teamRank, tId, myTeam.totalScore, p.name, p.score];
    room.questions.forEach((q, qi) => {
      const a = p.answers?.[qi];
      if (isInfoItem(q)) row.push("---");
      else if (q.type === 'multiple' && a !== undefined && a !== "") row.push(q.options[a]?.replace(/,/g, "") || "---");
      else if (q.type === 'buzzer') row.push(a ? "Gebuzzert & Richtig" : "---");
      else if (q.type === 'geo' && a?.lat) row.push(`${a.lat.toFixed(4)} / ${a.lng.toFixed(4)}`);
      else if (q.type === 'order' && Array.isArray(a)) row.push(`${countOrderCorrect(q, a)}/${getOrderItems(q).length} richtig`);
      else row.push(a?.toString().replace(/,/g, "") || "---");
    });
    return row;
  });

  rows.sort((a, b) => a[0] - b[0]);

  const csv = "\uFEFF" + [headers, ...rows].map(e => e.join(",")).join("\n");
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `Quizkopp_Export_${room.id}.csv`; a.click();
};

export const getBaseQuestionTemplate = () => ({
    type:'multiple',
    q:'',
    options:['','','',''],
    correctIndex:0,
    correctValue:'',
    timer:0,
    imgUrl:'',
    showImg:true, 
    showAnswers: true, 
    isJoker: false, 
    note: '',
    steps: [{text: '', points: 5}, {text: '', points: 3}, {text: '', points: 1}],
    targetLat: 51.165691, 
    targetLng: 10.451526,
    mapStyle: 'comic',
    startView: 'europe',
    orderItems: ['', '', '', ''],
    orderScoring: 'all',
    orderHint: '',
    zoomX: 50,
    zoomY: 50,
    zoomStart: 6,
    hostNotes: ''
});

export const getSlideTemplate = () => ({
    ...getBaseQuestionTemplate(),
    type: 'slide',
    showImg: false,
    showAnswers: false,
    timer: 0,
    isJoker: false
});

// --- AUFRÄUMEN: alte Räume & Spieler löschen (läuft im Hintergrund, wenn ein Quiz gestartet wird) ---
export const ROOM_MAX_AGE_MS = 12 * 60 * 60 * 1000;
 // Räume älter als 12 Stunden gelten als beendet

export const deleteDocsInChunks = async (refs) => {
  for (let i = 0; i < refs.length; i += 450) {
    const batch = writeBatch(db);
    refs.slice(i, i + 450).forEach(r => batch.delete(r));
    await batch.commit();
  }
};

export const deleteRoomWithPlayers = async (roomCode) => {
  const ps = await getDocs(query(collection(db, 'players'), where('roomCode', '==', roomCode)));
  await deleteDocsInChunks([...ps.docs.map(d => d.ref), doc(db, 'rooms', roomCode)]);
};

export const cleanupOldData = async (keepRoomCode) => {
  try {
    const now = Date.now();
    const roomsSnap = await getDocs(collection(db, 'rooms'));
    const liveRooms = new Set();
    const oldRoomRefs = [];
    roomsSnap.docs.forEach(d => {
      const created = d.data().createdAt || 0;
      if (d.id === keepRoomCode || now - created < ROOM_MAX_AGE_MS) liveRooms.add(d.id);
      else oldRoomRefs.push(d.ref);
    });
    const playersSnap = await getDocs(collection(db, 'players'));
    const orphanPlayerRefs = playersSnap.docs.filter(d => !liveRooms.has(d.data().roomCode)).map(d => d.ref);
    await deleteDocsInChunks([...oldRoomRefs, ...orphanPlayerRefs]);
    if (oldRoomRefs.length || orphanPlayerRefs.length) {
      console.log(`Aufgeräumt: ${oldRoomRefs.length} alte Räume, ${orphanPlayerRefs.length} alte Spieler.`);
    }
  } catch (err) {
    console.error('Aufräumen fehlgeschlagen:', err);
  }
};

// --- Fragetypen, die du von Hand bewertest ---
export const isManualGraded = (q) => ['text', 'step', 'geo', 'zoom'].includes(q?.type);

// --- REIHENFOLGE ---
export const getOrderItems = (q) => (q?.orderItems || []).map(s => (s || '').trim()).filter(Boolean);

const hashString = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const seededRandom = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Gemischte Reihenfolge – für alle Geräte gleich, nie schon richtig sortiert
export const getOrderShuffle = (q) => {
  const items = getOrderItems(q);
  const n = items.length;
  const idx = [...Array(n).keys()];
  const rnd = seededRandom(hashString((q?.q || '') + '|' + items.join('|')));
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  if (n > 1 && idx.every((v, i) => v === i)) idx.push(idx.shift());
  return idx;
};

export const countOrderCorrect = (q, answer) => Array.isArray(answer) ? answer.filter((v, i) => v === i).length : 0;
export const getOrderPoints = (q, answer) => {
  const n = getOrderItems(q).length;
  const c = countOrderCorrect(q, answer);
  if (q?.orderScoring === 'each') return c;
  if (q?.orderScoring === 'half') return c / 2; // ½ Punkt pro richtig platziertem Eintrag
  return n > 0 && c === n ? 1 : 0;
};

// --- BILD-ZOOM ---
export const ZOOM_DEFAULT_SECONDS = 30;
export const getZoomScale = (q, progress, revealed) => {
  if (revealed) return 1;
  const start = Number(q?.zoomStart) || 6;
  const end = 1.3; // am Ende noch leicht gezoomt – das ganze Bild gibt es erst bei der Auflösung
  return start - (start - end) * Math.min(1, Math.max(0, progress || 0));
};

// --- LÖSUNG ALS TEXT (für die Moderatoren-Ansicht) ---
export const getSolutionText = (q) => {
  if (!q) return '';
  switch (q.type) {
    case 'multiple': return `${'ABCD'[q.correctIndex] || '?'}: ${(q.options || [])[q.correctIndex] || '–'}`;
    case 'order': return getOrderItems(q).map((s, i) => `${i + 1}. ${s}`).join('\n');
    case 'swarm': return 'Keine feste Lösung – die Mehrheit gewinnt 🐟';
    case 'geo': return `Ziel-Pin bei ${Number(q.targetLat).toFixed(3)}, ${Number(q.targetLng).toFixed(3)}`;
    default: return q.correctValue || '– keine Lösung hinterlegt –';
  }
};

// --- TEAMFARBEN & AVATARE ---
export const TEAM_STYLES = [
  { emoji: '🦀', name: 'Krabben',  color: '#F97316' },
  { emoji: '⛵', name: 'Segler',   color: '#22C55E' },
  { emoji: '🐙', name: 'Kraken',   color: '#A855F7' },
  { emoji: '🐳', name: 'Wale',     color: '#3B82F6' },
  { emoji: '🧭', name: 'Lotsen',   color: '#EAB308' },
  { emoji: '🦞', name: 'Hummer',   color: '#EF4444' },
  { emoji: '🐚', name: 'Muscheln', color: '#EC4899' },
  { emoji: '🐬', name: 'Delfine',  color: '#14B8A6' },
  { emoji: '⚓', name: 'Anker',    color: '#64748B' },
  { emoji: '🚢', name: 'Dampfer',  color: '#A16207' },
  { emoji: '🦭', name: 'Robben',   color: '#06B6D4' },
  { emoji: '🦈', name: 'Haie',     color: '#84CC16' },
];

export const getTeamId = (p) => (p?.team && p.team.trim() !== '' ? p.team.trim() : p?.name || '');

// Das Symbol eines Teams: das, was beim Beitreten gewählt wurde – sonst fest aus dem Namen abgeleitet
export const getTeamStyleIndex = (teamId, players) => {
  const withStyle = (players || [])
    .filter(p => getTeamId(p) === teamId && Number.isInteger(p.teamStyle))
    .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  const n = TEAM_STYLES.length;
  const i = withStyle ? withStyle.teamStyle : hashString(teamId || '?');
  return ((i % n) + n) % n;
};
export const getTeamStyle = (teamId, players) => TEAM_STYLES[getTeamStyleIndex(teamId, players)];
export const getPlayerStyle = (player, players) => getTeamStyle(getTeamId(player), players);

// --- TOLERANTE ANTWORTPRÜFUNG (Flaschenpost & Co.) ---
// Egal: Groß/klein, Umlaute (ä = ae), Akzente, Satzzeichen, Leerzeichen, Artikel vorne.
// Kleine Tippfehler werden verziehen (je länger das Wort, desto mehr). Zahlen müssen exakt stimmen.
// Mehrere richtige Lösungen mit | trennen, z.B. "Elbphilharmonie | Elphi".
export const normalizeAnswer = (s) => {
  let t = String(s || '').toLowerCase().trim();
  t = t.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  t = t.normalize('NFD').replace(/[̀-ͯ]/g, '');
  t = t.replace(/^(der|die|das|den|dem|des|ein|eine|einen|the|a|an)\s+/, '');
  return t.replace(/[^a-z0-9]/g, '');
};

const levenshtein = (a, b) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
};

export const getAnswerAlternatives = (answers) => String(answers || '').split(/[|\n]/).map(s => s.trim()).filter(Boolean);

// Toleranz bei Buchstaben: bis 4 Zeichen keine, bis 7 Zeichen 1 Fehler, bis 12 Zeichen 2, darüber 3.
// Zahlen in der Lösung müssen IMMER exakt stimmen (auch in "Stage 3" oder "Apollo 11").
// exact = true: nur Groß/klein, Umlaute, Leer- und Satzzeichen sind egal – keine Tippfehler.
export const getAnswerTolerance = (len) => (len <= 4 ? 0 : len <= 7 ? 1 : len <= 12 ? 2 : 3);

export const isAnswerCorrect = (input, answers, exact = false) => {
  const given = normalizeAnswer(input);
  if (!given) return false;
  return getAnswerAlternatives(answers).some(alt => {
    const want = normalizeAnswer(alt);
    if (!want) return false;
    if (given === want) return true;
    if (exact) return false;
    const digits = (s) => s.replace(/[^0-9]/g, '');
    if (digits(given) !== digits(want)) return false; // Zahlen müssen stimmen
    const letters = (s) => s.replace(/[0-9]/g, '');
    const lw = letters(want);
    if (!lw) return false; // reine Zahl: schon oben exakt verglichen
    return levenshtein(letters(given), lw) <= getAnswerTolerance(lw.length);
  });
};

// --- RUNDEN & JOKER ---
// Index der Runden-Folie, zu der ein Element gehört (-1 = vor der ersten Runde)
export const getRoundIdx = (questions, idx) => {
  for (let i = Math.min(idx, (questions || []).length - 1); i >= 0; i--) if (questions[i]?.type === 'round') return i;
  return -1;
};
// Neues Modell: Joker pro Runde (jokerRound an der Runden-Folie). Altes Modell: ein Joker pro Quiz bei markierten Fragen.
export const usesRoundJokers = (questions) => (questions || []).some(x => x?.type === 'round' && x.jokerRound !== undefined);
// Für welchen „Joker-Topf“ gilt die Frage? null = hier gibt es keinen Joker
export const getJokerScope = (room, idx) => {
  const qs = room?.questions || [];
  const q = qs[idx];
  if (!q || isInfoItem(q)) return null;
  if (usesRoundJokers(qs)) {
    const r = getRoundIdx(qs, idx);
    return r >= 0 && qs[r].jokerRound ? `r${r}` : null;
  }
  return room.allowJokers && q.isJoker ? 'quiz' : null;
};
export const usedJokerAt = (p, idx) => !!p && (p.jokerQuestion === idx || Object.values(p.jokers || {}).includes(idx));
export const jokerUsedInScope = (p, scope) => (scope === 'quiz' ? !!p?.jokerUsed || !!(p?.jokers || {}).quiz : !!(p?.jokers || {})[scope]);

// Rangliste nur für die aktuelle Runde: Punkte seit Rundenstart (room.roundTotals[rundenIndex] = Stand bei Rundenbeginn)
export const getRoundRanking = (teams, room) => {
  const r = getRoundIdx(room?.questions, room?.currentQuestionIndex ?? 0);
  const base = (room?.roundTotals || {})[r] || {};
  const rows = teams.map(t => ({ ...t, totalScore: Math.round(((t.totalScore || 0) - (base[t.name] || 0)) * 10) / 10 }));
  rows.sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || b.totalScore - a.totalScore); // Rausgenommene ans Ende
  rows.forEach(t => { t.rank = 1 + rows.filter(o => (o.out ? 1 : 0) < (t.out ? 1 : 0) || ((o.out ? 1 : 0) === (t.out ? 1 : 0) && o.totalScore > t.totalScore)).length; });
  return { rows, roundIdx: r, title: r >= 0 ? (room.questions[r].q || 'Diese Runde') : 'Bisher' };
};

// Wo stehen wir? Runde x von y und Frage a von b innerhalb der Runde (null, wenn das Quiz keine Runden hat)
export const getRoundProgress = (questions, idx) => {
  const qs = questions || [];
  const r = getRoundIdx(qs, idx);
  if (r < 0) return null;
  let end = qs.findIndex((x, j) => j > r && x.type === 'round'); if (end === -1) end = qs.length;
  const inRound = qs.slice(r + 1, end).map((x, k) => ({ x, i: r + 1 + k })).filter(o => !isInfoItem(o.x));
  return {
    roundNo: qs.slice(0, r + 1).filter(x => x.type === 'round').length,
    roundCount: qs.filter(x => x.type === 'round').length,
    title: (qs[r].q || '').trim(),
    qNo: inRound.filter(o => o.i <= idx).length,
    qCount: inRound.length,
  };
};

// ---------- 🏁 Rundenabschluss ----------
// Alles, was die Abschlussfolie zeigt – berechnet aus den Daten, die das Quiz ohnehin speichert
export const getRoundSummary = (room, players) => {
  const qs = room?.questions || [];
  const idx = room?.currentQuestionIndex ?? 0;
  const r = getRoundIdx(qs, idx);
  const pl = players || [];
  const teamOf = (p) => (p.team && p.team.trim() !== '' ? p.team.trim() : p.name);
  const teamIds = [...new Set(pl.map(teamOf))];
  const from = r + 1, to = idx; // Inhalte der Runde: zwischen Runden-Start und dieser Folie
  const items = qs.slice(from, to).map((x, k) => ({ x, i: from + k }));
  const questions = items.filter(o => !isInfoItem(o.x));
  const games = items.filter(o => isGameItem(o.x));

  // Wie viele Teams lagen bei welcher Frage richtig? (nur Fragen mit gespeicherter Wertung)
  const stats = questions.map(({ x, i }) => {
    const graded = teamIds.filter(t => pl.some(p => teamOf(p) === t && p.awarded && p.awarded[i] !== undefined));
    const right = graded.filter(t => pl.some(p => teamOf(p) === t && (p.awarded?.[i] || 0) > 0));
    return { i, title: (x.q || '').trim() || 'Frage', type: x.type, graded: graded.length, right: right.length, share: graded.length ? right.length / graded.length : null };
  }).filter(s => s.graded > 0 && !['estimation', 'geo', 'swarm'].includes(s.type)); // Schätz-/Geo-/Schwarmfragen haben kein „richtig“
  const byShare = [...stats].sort((a, b) => a.share - b.share || a.i - b.i);
  const hardest = byShare[0] || null;
  const easiest = byShare.length > 1 ? [...stats].sort((a, b) => b.share - a.share || a.i - b.i)[0] : null;

  const jokerTeams = new Set(pl.filter(p => [p.jokerQuestion, ...Object.values(p.jokers || {})].some(j => typeof j === 'number' && j > r && j < idx)).map(teamOf)).size;
  const sorted = getSortedTeams(pl, room);
  const rr = getRoundRanking(sorted, room);

  return {
    roundIdx: r,
    roundNo: r >= 0 ? qs.slice(0, r + 1).filter(x => x.type === 'round').length : 0,
    roundCount: qs.filter(x => x.type === 'round').length,
    title: r >= 0 ? ((qs[r].q || '').trim() || 'Diese Runde') : 'Diese Runde',
    jokerRound: r >= 0 && !!qs[r].jokerRound,
    questionCount: questions.length,
    gameCount: games.length,
    hardest: hardest && easiest && hardest.i === easiest.i ? null : hardest,
    easiest: easiest && hardest && easiest.share === hardest.share ? null : easiest,
    jokerTeams,
    teamCount: teamIds.length,
    roundRows: rr.rows,
    totalRows: sorted,
    hasRoundBase: r >= 0 && !!(room?.roundTotals || {})[r],
  };
};

// Aufdeck-Schritte der Abschlussfolie (Schritt 0 = nur „Das war …“)
export const getRoundEndSteps = (q, room, players) => {
  if (!q || q.type !== 'roundEnd') return [];
  const s = getRoundSummary(room, players);
  const steps = [];
  if (q.endHighlights !== false) {
    if ((s.roundRows || []).some(t => t.totalScore > 0)) steps.push('winner');
    if (s.hardest) steps.push('hardest');
    if (s.easiest) steps.push('easiest');
    if (s.jokerRound && s.jokerTeams > 0) steps.push('joker');
  }
  if (q.endRoundRank !== false && (s.roundRows || []).length) steps.push('roundRank');
  if (q.endTotal && (s.totalRows || []).length) steps.push('total');
  return steps;
};
