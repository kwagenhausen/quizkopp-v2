import { getBaseQuestionTemplate, getMediaType, getOrderItems, getSlideTemplate, isInfoItem, isSlideLike } from './helpers';
import { isFsImage } from './images';
import { getLayoutInfo, getSlideBullets, getSlideLayout } from '../components/Slides';
import { makeStage } from '../components/Quest';
import { isRiddlePlayable } from './puzzles';

// --- EDITOR: TYPEN, VORLAGEN & PRÜFUNG ---
export const QUESTION_TYPES = [
  { type: 'multiple',   icon: '🔤', label: 'Multiple Choice', desc: '4 Antworten, eine davon ist richtig' , group: 'question' },
  { type: 'text',       icon: '✍️', label: 'Freitext',        desc: 'Spieler tippen ihre Antwort, du bewertest' , group: 'question' },
  { type: 'estimation', icon: '⚖️', label: 'Schätzfrage',     desc: 'Das Team, das am nächsten dran ist, gewinnt' , group: 'question' },
  { type: 'swarm',      icon: '🐟', label: 'Schwarmfrage',    desc: 'Keine richtige Antwort – Punkte gibt es für die Mehrheit' , group: 'question' },
  { type: 'buzzer',     icon: '🔔', label: 'Buzzer',          desc: 'Wer zuerst drückt, darf antworten' , group: 'question' },
  { type: 'step',       icon: '🪜', label: 'Stufen-Rätsel',   desc: 'Hinweise nacheinander – früh raten bringt mehr Punkte' , group: 'question' },
  { type: 'geo',        icon: '🗺️', label: 'Geo-Quiz',        desc: 'Pin auf der Karte setzen, Entfernung zählt' , group: 'question' },
  { type: 'order',      icon: '🔢', label: 'Reihenfolge',     desc: 'Einträge in die richtige Reihenfolge bringen' , group: 'question' },
  { type: 'zoom',       icon: '🔍', label: 'Bild-Zoom',       desc: 'Ein Ausschnitt zoomt langsam heraus – wer erkennt es zuerst?' , group: 'question' },
  { type: 'regatta',    icon: '🚣', label: 'Ruder-Regatta',   desc: 'Kurzes Action-Spiel: die Handys sind die Ruder' , group: 'game' },
  { type: 'glasen',     icon: '⏱️', label: 'Glasen',          desc: 'Kurzes Spiel: blind bei genau 10 Sekunden stoppen' , group: 'game' },
  { type: 'flags',      icon: '🚩', label: 'Signalflaggen-Memo', desc: 'Flaggenfolge merken und nachtippen – jede Runde eine mehr' , group: 'game' },
  { type: 'hering',     icon: '🐟', label: 'Hau den Hering', desc: 'Heringe antippen, bevor sie abtauchen – Krabben kosten Punkte' , group: 'game' },
  { type: 'seagull',    icon: '🕊️', label: 'Möwenflug',      desc: 'Die Möwe durch die Lücken zwischen den Dalben lenken' , group: 'game' },
  { type: 'quest',      icon: '🍾', label: 'Flaschenpost',    desc: 'Escape-Quest: Rätsel in Stages, eigene Runde' , group: 'game' },
  { type: 'round',      icon: '🎬', label: 'Neue Runde',      desc: 'Startfolie einer Runde – gliedert deinen Ablauf' , group: 'slide' },
  { type: 'slide',      icon: '🖼️', label: 'Folie',           desc: 'Bild oder Text, z.B. Regeln oder Erklärung' , group: 'slide' },
  { type: 'roundEnd',   icon: '🏁', label: 'Rundenabschluss', desc: '„Das war …“ mit Highlights und Rundenwertung' , group: 'slide' },
  { type: 'break',      icon: '⏸️', label: 'Zwischenstand',   desc: 'Zeigt allen das aktuelle Ranking' , group: 'slide' },
];

export const TYPE_GROUPS = [
  { key: 'question', label: '❓ Quizfragen', desc: 'Klassische Fragen mit Antworten' },
  { key: 'game',     label: '🎮 Games',      desc: 'Mini-Spiele – kurz zwischendurch oder als eigene Runde' },
  { key: 'slide',    label: '🖼️ Folien & Ablauf', desc: 'Runden, Infos und Zwischenstände' },
];
export const getTypeInfo = (type) => QUESTION_TYPES.find(t => t.type === type) || QUESTION_TYPES[0];

export const makeKey = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const withKey = (q) => (q && q._key ? q : { ...q, _key: makeKey() });

export const DEFAULT_GEO = { lat: 51.165691, lng: 10.451526 };

export const createItem = (type) => {
  const base = isSlideLike({ type }) ? getSlideTemplate() : getBaseQuestionTemplate();
  return applyTypeDefaults({ ...base, type, _key: makeKey() }, type);
};

// Sorgt dafür, dass beim Typwechsel alle nötigen Felder da sind
export const applyTypeDefaults = (q, type) => {
  const n = { ...q, type };
  if (type === 'round' && n.jokerRound === undefined) n.jokerRound = true; // neue Runden: Joker erlaubt
  if (type === 'roundEnd') { n.endHighlights = n.endHighlights ?? true; n.endRoundRank = n.endRoundRank ?? true; n.endTotal = n.endTotal ?? false; n.showCaptain = n.showCaptain ?? true; }
  if (type === 'step' && !(n.steps && n.steps.length)) n.steps = [{ text: '', points: 5 }, { text: '', points: 3 }, { text: '', points: 1 }];
  if (type === 'geo') {
    n.targetLat = n.targetLat ?? DEFAULT_GEO.lat;
    n.targetLng = n.targetLng ?? DEFAULT_GEO.lng;
    n.mapStyle = n.mapStyle || 'comic';
    n.startView = n.startView || 'europe';
  }
  if (isInfoItem({ type })) { n.timer = 0; n.isJoker = false; }
  if (isSlideLike({ type })) {
    n.showImg = n.showImg ?? false;
    n.slideBg = n.slideBg || 'navy';
    n.showCaptain = n.showCaptain ?? true;
    n.captainText = n.captainText ?? '';
    n.slideBullets = n.slideBullets && n.slideBullets.length ? n.slideBullets : ['', '', ''];
    n.pauseMinutes = n.pauseMinutes ?? 10;
  }
  if (type === 'slide' && !n.slideLayout) n.slideLayout = n.imgUrl ? 'image' : 'title';
  if (type === 'multiple' && !(n.options && n.options.length === 4)) n.options = ['', '', '', ''];
  if (type === 'swarm') {
    n.swarmMode = n.swarmMode || 'text'; n.swarmScoring = n.swarmScoring || 'ranked'; n.swarmTopPoints = n.swarmTopPoints || 3;
    if (!(n.options && n.options.length >= 2)) n.options = ['', '', '', ''];
  }
  if (type === 'glasen') { n.glasenTarget = n.glasenTarget || 10; n.glasenVisible = n.glasenVisible ?? 3; if (!n.q) n.q = 'Glasen'; }
  if (type === 'quest') {
    n.questMinutes = n.questMinutes || 10; n.questHintMode = n.questHintMode || 'time'; n.questHintSeconds = n.questHintSeconds || 30; n.questHintPoints = n.questHintPoints || 1;
    n.questBonus = n.questBonus ?? true; n.questBonusMode = n.questBonusMode || (n.questBonus === false ? 'off' : 'auto');
    if (!n.questStages || !n.questStages.length) n.questStages = [makeStage(1), makeStage(2), makeStage(3)];
    if (!n.q) n.q = 'Die Flaschenpost';
  }
  if (type === 'flags') { n.flagStart = n.flagStart || 3; n.flagCount = n.flagCount || 8; n.arcadeAttempts = n.arcadeAttempts || 2; if (!n.q) n.q = 'Signalflaggen-Memo'; }
  if (type === 'hering') { n.heringSeconds = n.heringSeconds || 30; if (!n.q) n.q = 'Hau den Hering'; }
  if (type === 'seagull') { n.arcadeAttempts = n.arcadeAttempts || 2; if (!n.q) n.q = 'Möwenflug'; }
  if (type === 'regatta') { n.regattaMode = n.regattaMode || 'rhythm'; n.regattaSeconds = n.regattaSeconds || 20; if (!n.q) n.q = 'Ruder-Regatta'; }
  if (type === 'order' && !(n.orderItems && n.orderItems.length >= 3)) n.orderItems = ['', '', '', ''];
  if (type === 'zoom') {
    n.zoomX = n.zoomX ?? 50; n.zoomY = n.zoomY ?? 50; n.zoomStart = n.zoomStart || 6;
    n.zoomMode = n.zoomMode || 'stop'; // neu: Zoom läuft auf den Handys, Stopp-Prinzip
    if (n.zoomMode === 'stop') n.timer = 0;
    else if (!(n.timer > 0)) n.timer = 30; // klassisch: der Zoom läuft im Takt des Timers
  }
  return n;
};

export const getItemTitle = (q) => {
  if (q.q && q.q.trim()) return q.q.trim();
  if (q.type === 'buzzer') return 'Buzzer-Runde';
  if (q.type === 'break') return 'Zwischenstand';
  if (q.type === 'roundEnd') return 'Rundenabschluss';
  if (q.type === 'slide') return getLayoutInfo(getSlideLayout(q)).label;
  if (q.type === 'round') return 'Neue Runde';
  if (q.type === 'regatta') return 'Ruder-Regatta';
  if (q.type === 'glasen') return 'Glasen';
  if (q.type === 'flags') return 'Signalflaggen-Memo';
  if (q.type === 'hering') return 'Hau den Hering';
  if (q.type === 'seagull') return 'Möwenflug';
  if (q.type === 'quest') return 'Die Flaschenpost';
  return 'Neue Frage';
};

export const getWarnings = (q) => {
  const w = [];
  const needsText = ['multiple', 'text', 'estimation', 'step', 'geo', 'order', 'zoom', 'swarm'].includes(q.type);
  if (q.type === 'swarm' && q.swarmMode === 'choice' && (q.options || []).filter(o => (o || '').trim()).length < 2) w.push('Mindestens 2 Auswahlmöglichkeiten eintragen');
  if (needsText && !(q.q || '').trim()) w.push(q.type === 'step' ? 'Kategorie / Hauptfrage fehlt' : 'Fragetext fehlt');
  if (q.type === 'multiple') {
    const filled = (q.options || []).filter(o => (o || '').trim());
    if (filled.length < 2) w.push('Mindestens 2 Antworten eintragen');
    else if (!((q.options || [])[q.correctIndex] || '').trim()) w.push('Die markierte richtige Antwort ist leer');
  }
  if (q.type === 'step' && !(q.steps || []).some(s => (s.text || '').trim())) w.push('Noch keine Hinweise eingetragen');
  if (q.type === 'geo' && Number(q.targetLat) === DEFAULT_GEO.lat && Number(q.targetLng) === DEFAULT_GEO.lng) w.push('Ziel noch nicht gesetzt (steht auf der Standardposition)');
  if (q.type === 'slide') {
    const lay = getSlideLayout(q);
    if ((lay === 'image' || lay === 'imageText') && !q.imgUrl) w.push('Bild fehlt');
    if (lay === 'rules' && getSlideBullets(q).length === 0) w.push('Noch keine Punkte eingetragen');
    if (['title', 'imageText', 'quote'].includes(lay) && !(q.q || '').trim()) w.push(lay === 'quote' ? 'Text fehlt' : 'Überschrift fehlt');
  }
  if (q.type === 'round' && !(q.q || '').trim()) w.push('Name der Runde fehlt');
  if (q.type === 'order' && getOrderItems(q).length < 3) w.push('Mindestens 3 Einträge eintragen');
  if (q.type === 'zoom' && !q.imgUrl) w.push('Bild fehlt');
  if (q.type === 'quest') {
    const riddles = (q.questStages || []).flatMap(st => st.riddles || []);
    if (!riddles.some(isRiddlePlayable)) w.push('Noch kein spielbares Rätsel');
    else if (riddles.some(r => ((r.text || '').trim() || r.kind) && !isRiddlePlayable(r))) w.push('Mindestens ein Rätsel ist unvollständig (Lösung, Puzzle-Bild oder Gitter fehlt) – es wird übersprungen');
  }
  if (getMediaType(q.imgUrl) === 'image' && q.imgUrl && !isFsImage(q.imgUrl) && !/^(https?:|\/|data:)/i.test(q.imgUrl)) w.push('Der Medien-Link sieht ungültig aus');
  return w;
};
