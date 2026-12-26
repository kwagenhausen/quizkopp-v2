import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { ArrowDown, ArrowUp, ChevronLeft, Clock, Copy, Download, FolderOpen, ImageIcon, Play, Plus, Trash2, Upload, X } from 'lucide-react';
import { GeoMap, MAP_STYLES, MAP_VIEWS, MapErrorBoundary } from '../components/GeoMap';
import { FieldLabel, ImageInput, Modal, QuizImage, Toggle, TypePicker, ZoomFocusPicker } from '../components/ui';
import { db } from '../firebase';
import { ZOOM_DEFAULT_SECONDS, getMediaType, getQuestionNumber, getQuestionTotal, getRoundNumber, getSlideTemplate, getJokerScope, isGameItem, isInfoItem, isSlideLike, usesRoundJokers } from '../lib/helpers';
import { uploadQuizImage } from '../lib/images';
import { DEFAULT_GEO, QUESTION_TYPES, applyTypeDefaults, createItem, getItemTitle, getTypeInfo, getWarnings, makeKey, withKey } from '../lib/questionTypes';
import { EditorPreview } from './EditorPreview';
import { SLIDE_LAYOUTS, SLIDE_THEMES, getItemTheme, getSlideLayout } from '../components/Slides';
import { QUEST_BONUS_MODES, getQuestBonusMode, makeRiddle, makeStage } from '../components/Quest';
import { SWARM_SCORING } from '../lib/swarm';
import { GEO_MODES, getGeoBetTiers, getGeoMode, getGeoRankPoints, getGeoTiers, getGeoTopPoints } from '../lib/geoScoring';
import { getZoomAnswerSeconds, getZoomMode, getZoomSeconds, getZoomTiers } from '../lib/zoomStop';
import { RIDDLE_TYPES, getRiddleKind, isRiddlePlayable, makeGrid } from '../lib/puzzles';
import { GridEditor } from '../components/Puzzles';
import { TimingModal, timingStatus } from '../components/TimingPanel';
import { estimateItemSeconds, estimateQuiz, fmtDuration, fmtItem, getTiming, lastRun } from '../lib/timing';
import { QuestImportModal, QuestPromptModal, QuestReviseModal } from '../components/QuestAI';
import { QuestionSwapModal, QuizAIModal } from '../components/QuizAI';

// Alte Quizze (Joker pro Quiz bei markierten Fragen) auf Joker pro Runde umstellen
const migrateJokers = (items, allowJokers) => {
  if (usesRoundJokers(items) || !items.some(x => x.type === 'round')) return items;
  return items.map((x, i) => {
    if (x.type !== 'round') return x;
    let end = items.findIndex((y, j) => j > i && y.type === 'round'); if (end === -1) end = items.length;
    return { ...x, jokerRound: !!allowJokers && items.slice(i + 1, end).some(y => y.isJoker) };
  });
};

export function HostSetup({ onCreate, onBack, db, initialQuiz }) {
  const [title, setTitle] = useState(initialQuiz ? initialQuiz.title : '');
  const [folder, setFolder] = useState(initialQuiz ? initialQuiz.folder || '' : '');
  const [allowJokers, setAllowJokers] = useState(initialQuiz ? initialQuiz.allowJokers !== false : true);
  const [sidebarMode, setSidebarMode] = useState(initialQuiz?.sidebarMode || 'total');
  const [qs, setQs] = useState(() => migrateJokers((initialQuiz && initialQuiz.questions && initialQuiz.questions.length ? initialQuiz.questions : [createItem('multiple')]).map(withKey), initialQuiz ? initialQuiz.allowJokers !== false : true));
  const [selectedKey, setSelectedKey] = useState(null);
  const [picker, setPicker] = useState(null);        // { mode: 'add' | 'change' }
  const [showSettings, setShowSettings] = useState(false);
  const [showQuizAI, setShowQuizAI] = useState(false);
  const [swapKey, setSwapKey] = useState(null);
  const [timing, setTiming] = useState(() => getTiming(initialQuiz?.timing));
  const [showTiming, setShowTiming] = useState(false);
  const [learnStats, setLearnStats] = useState(null); // gelernte Zeiten aus echten Quizabenden
  useEffect(() => { getDoc(doc(db, 'quiz_templates', '_timing_stats')).then(sn => { if (sn.exists()) setLearnStats(sn.data().types || null); }).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const timingFull = { ...timing, stats: learnStats };
  const runs = initialQuiz?.runs || [];
  const lastItems = lastRun(runs)?.items || {};
  const [showMore, setShowMore] = useState(false);
  const [showPreview, setShowPreview] = useState(() => { try { return localStorage.getItem('quizkopp-preview') !== 'off'; } catch (e) { return true; } });
  const togglePreview = (on) => { setShowPreview(on); try { localStorage.setItem('quizkopp-preview', on ? 'on' : 'off'); } catch (e) {} };
  const [toast, setToast] = useState(null);           // { msg, undo }
  const [saveState, setSaveState] = useState(initialQuiz?.id ? 'saved' : 'idle');
  const [importing, setImporting] = useState(null);
  const [dragKey, setDragKey] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const [collapsed, setCollapsed] = useState({}); // zugeklappte Runden (nach _key)
  const [questAI, setQuestAI] = useState(null);     // { mode: 'prompt' | 'import', key }

  const quizIdRef = useRef(initialQuiz?.id || null);
  const firstRender = useRef(true);
  const saveTimer = useRef(null);
  const toastTimer = useRef(null);
  const fileInputRef = useRef(null);
  const slideImportRef = useRef(null);
  const slideImportTarget = useRef(null);

  const selectedIndex = Math.max(0, qs.findIndex(q => q._key === selectedKey));
  const selected = qs[selectedIndex] || null;

  useEffect(() => { if (!selectedKey && qs[0]) setSelectedKey(qs[0]._key); }, [selectedKey, qs]);
  useEffect(() => { setShowMore(false); }, [selectedKey]);

  // --- Hinweise unten einblenden (ersetzt die Browser-Popups) ---
  const showToast = (msg, undo = null) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, undo });
    toastTimer.current = setTimeout(() => setToast(null), undo ? 7000 : 3500);
  };

  // --- Automatisch speichern ---
  const saveNow = async (data) => {
    const payload = data || { title, folder, allowJokers, qs, timing, sidebarMode };
    if (!payload.title.trim()) { setSaveState('needsTitle'); return false; }
    const record = { title: payload.title.trim(), folder: payload.folder.trim(), questions: payload.qs, allowJokers: payload.allowJokers, timing: payload.timing || timing, sidebarMode: payload.sidebarMode || sidebarMode };
    if (JSON.stringify(record).length > 950000) { setSaveState('tooBig'); return false; }
    setSaveState('saving');
    try {
      if (quizIdRef.current) {
        await updateDoc(doc(db, 'quiz_templates', quizIdRef.current), record);
      } else {
        const ref = doc(collection(db, 'quiz_templates'));
        quizIdRef.current = ref.id;
        await setDoc(ref, { ...record, createdAt: Date.now() });
      }
      setSaveState('saved');
      return true;
    } catch (err) {
      console.error(err);
      setSaveState('error');
      return false;
    }
  };

  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    setSaveState(title.trim() ? 'dirty' : 'needsTitle');
    clearTimeout(saveTimer.current);
    const snapshot = { title, folder, allowJokers, qs, timing, sidebarMode };
    saveTimer.current = setTimeout(() => saveNow(snapshot), 1200);
    return () => clearTimeout(saveTimer.current);
  }, [title, folder, allowJokers, qs, timing, sidebarMode]);

  const flushSave = async () => {
    clearTimeout(saveTimer.current);
    if (saveState === 'dirty' || saveState === 'error') await saveNow();
  };

  // --- Bearbeiten ---
  const updateItem = (key, patch) => setQs(prev => prev.map(q => q._key === key ? { ...q, ...patch } : q));
  const updateStep = (key, sIdx, patch) => setQs(prev => prev.map(q => q._key === key ? { ...q, steps: q.steps.map((s, i) => i === sIdx ? { ...s, ...patch } : s) } : q));

  const insertAfterSelected = (items) => {
    setQs(prev => {
      const idx = prev.findIndex(q => q._key === selectedKey);
      const n = [...prev];
      n.splice(idx === -1 ? n.length : idx + 1, 0, ...items);
      return n;
    });
    setSelectedKey(items[0]._key);
  };

  const addItem = (type) => {
    setPicker(null);
    if (type !== 'round') { insertAfterSelected([createItem(type)]); return; }
    // Neue Runde: davor automatisch einen Zwischenstand einfügen, falls die vorige Runde keinen hat
    const idx = qs.findIndex(q => q._key === selectedKey);
    const insertAt = idx === -1 ? qs.length : idx + 1;
    const before = qs.slice(0, insertAt);
    const roundsBefore = before.filter(q => q.type === 'round').length;
    const lastItem = before[before.length - 1];
    const hasContentBefore = before.some(q => !isInfoItem(q));
    const round = createItem('round');
    round.q = `Runde ${roundsBefore + 1}`;
    const items = [];
    if (hasContentBefore && lastItem && lastItem.type !== 'break') {
      const brk = createItem('break');
      brk.q = roundsBefore > 0 ? `Zwischenstand nach Runde ${roundsBefore}` : 'Zwischenstand';
      items.push(brk);
    }
    items.push(round);
    setQs(prev => { const n = [...prev]; n.splice(insertAt, 0, ...items); return n; });
    setSelectedKey(round._key);
    if (items.length > 1) showToast('Neue Runde angelegt – mit Zwischenstand davor');
  };
  // 🏁 Abschlussfolie(n) ans Ende der genannten Runden setzen (vor einen direkt folgenden Zwischenstand)
  const addRoundEnds = (roundKeys) => {
    let added = 0;
    const n = [...qs];
    roundKeys.forEach(key => {
      const r = n.findIndex(x => x._key === key);
      if (r === -1) return;
      let end = n.findIndex((x, j) => j > r && x.type === 'round'); if (end === -1) end = n.length;
      if (n.slice(r + 1, end).some(x => x.type === 'roundEnd')) return;
      let at = end;
      while (at - 1 > r && n[at - 1].type === 'break') at--; // vor den Zwischenstand
      n.splice(at, 0, createItem('roundEnd'));
      added++;
    });
    if (added) setQs(n);
    showToast(added > 1 ? `${added} Abschlussfolien eingefügt` : added === 1 ? 'Abschlussfolie eingefügt' : 'Alle Runden haben schon eine Abschlussfolie');
  };
  const changeType = (type) => { if (selected) updateItem(selected._key, applyTypeDefaults(selected, type)); setPicker(null); };

  const duplicateItem = (key) => {
    const src = qs.find(q => q._key === key);
    if (!src) return;
    const copy = { ...JSON.parse(JSON.stringify(src)), _key: makeKey() };
    setQs(prev => { const i = prev.findIndex(q => q._key === key); const n = [...prev]; n.splice(i + 1, 0, copy); return n; });
    setSelectedKey(copy._key);
    showToast('Kopie eingefügt');
  };

  const deleteItem = (key) => {
    const idx = qs.findIndex(q => q._key === key);
    if (idx === -1) return;
    const removed = qs[idx];
    const next = qs.filter(q => q._key !== key);
    setQs(next);
    if (selectedKey === key) setSelectedKey(next[Math.min(idx, next.length - 1)]?._key || null);
    showToast(`„${getItemTitle(removed).slice(0, 40)}“ gelöscht`, () => {
      setQs(prev => { const n = [...prev]; n.splice(Math.min(idx, n.length), 0, removed); return n; });
      setSelectedKey(removed._key);
      setToast(null);
    });
  };

  const moveItem = (key, dir) => setQs(prev => {
    const i = prev.findIndex(q => q._key === key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= prev.length) return prev;
    const n = [...prev];
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });

  // --- Drag & Drop in der Ablaufliste ---
  const onDragOverItem = (e, index) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    setDropIndex(e.clientY < rect.top + rect.height / 2 ? index : index + 1);
  };
  const onDropList = (e) => {
    e.preventDefault();
    if (!dragKey || dropIndex === null) { setDragKey(null); setDropIndex(null); return; }
    setQs(prev => {
      const from = prev.findIndex(q => q._key === dragKey);
      if (from === -1) return prev;
      const n = [...prev];
      const [item] = n.splice(from, 1);
      n.splice(dropIndex > from ? dropIndex - 1 : dropIndex, 0, item);
      return n;
    });
    setDragKey(null); setDropIndex(null);
  };

  // --- Globale Aktionen (mit Rückgängig statt Rückfrage) ---
  const applyGlobal = (field, value, label) => {
    const before = qs;
    setQs(qs.map(q => isInfoItem(q) ? q : { ...q, [field]: value }));
    showToast(`${label} – für alle Fragen übernommen`, () => { setQs(before); setToast(null); });
  };

  // --- Folien-Import ---
  const openSlideImport = (atEnd = false) => { slideImportTarget.current = atEnd ? 'end' : 'selected'; slideImportRef.current?.click(); };
  const handleSlideImport = async (e) => {
    const files = Array.from(e.target.files || [])
      .filter(f => f.type.startsWith('image/'))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    e.target.value = '';
    if (files.length === 0) return;
    const target = slideImportTarget.current;
    const newSlides = [];
    let failed = 0;
    setImporting({ done: 0, total: files.length });
    for (let i = 0; i < files.length; i++) {
      try {
        const ref = await uploadQuizImage(files[i]);
        newSlides.push({ ...getSlideTemplate(), imgUrl: ref, q: files[i].name.replace(/\.[^.]+$/, ''), _key: makeKey() });
      } catch (err) { console.error(err); failed++; }
      setImporting({ done: i + 1, total: files.length });
    }
    setImporting(null);
    if (newSlides.length === 0) { showToast('Keine Folie konnte gespeichert werden.'); return; }
    const isEmptyStart = qs.length === 1 && !qs[0].q && !qs[0].imgUrl && qs[0].type === 'multiple';
    if (isEmptyStart) { setQs(newSlides); setSelectedKey(newSlides[0]._key); }
    else if (target === 'end') { setQs(prev => [...prev, ...newSlides]); setSelectedKey(newSlides[0]._key); }
    else insertAfterSelected(newSlides);
    setShowSettings(false);
    showToast(`${newSlides.length} Folie(n) eingefügt${failed ? ` – ${failed} fehlgeschlagen` : ''}`);
  };

  // --- CSV ---
  const downloadCsvTemplate = () => {
    const headers = "Typ;Frage;Option 1;Option 2;Option 3;Option 4;Lösung;Timer;Bild/Video/Audio URL;Notiz\n";
    const rows = [
      "multiple;Wie hoch ist der Eiffelturm?;300m;330m;350m;400m;2;30;;Der Eiffelturm wurde 1889 zur Weltausstellung erbaut.",
      "text;Wer schrieb Faust?;-;-;-;-;Goethe;30;;",
      "estimation;Wie alt wurde die älteste Schildkröte?;-;-;-;-;188;30;;",
      "buzzer;Erkenne dieses Lied (Audio läuft über Beamer);-;-;-;-;Queen - Bohemian Rhapsody;0;/song1.mp3;",
      "slide;Runde 2: Geografie;-;-;-;-;-;0;;Jetzt wird's international!",
      "break;Ende von Runde 1 - Zwischenstand!;-;-;-;-;-;0;;",
    ];
    const blob = new Blob(["﻿" + headers + rows.join("\n") + "\n"], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "Quizkopp_Vorlage.csv"; a.click();
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const lines = event.target.result.split(/\r\n|\n|\r/);
      const newQuestions = [];
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const cols = line.split(';');
        if (cols.length < 2) continue;
        const type = cols[0].toLowerCase().trim();
        if (!QUESTION_TYPES.some(t => t.type === type)) continue;
        const parsedQ = createItem(type);
        parsedQ.q = cols[1] || "";
        if (type === 'multiple') parsedQ.options = [cols[2] || "", cols[3] || "", cols[4] || "", cols[5] || ""];
        parsedQ.correctIndex = (parseInt(cols[6]) - 1) || 0;
        parsedQ.correctValue = cols[6] && cols[6] !== '-' ? cols[6] : "";
        parsedQ.timer = parseInt(cols[7]) || 0;
        parsedQ.imgUrl = cols[8] || "";
        parsedQ.note = cols[9] || "";
        newQuestions.push(parsedQ);
      }
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (newQuestions.length === 0) { showToast('Keine gültigen Fragen gefunden – bitte Format prüfen.'); return; }
      const before = qs;
      const isEmptyStart = qs.length === 1 && !qs[0].q && !qs[0].imgUrl && qs[0].type === 'multiple';
      setQs(isEmptyStart ? newQuestions : [...qs, ...newQuestions]);
      setSelectedKey(newQuestions[0]._key);
      setShowSettings(false);
      showToast(`${newQuestions.length} Fragen importiert`, () => { setQs(before); setToast(null); });
    };
    reader.readAsText(file, "UTF-8");
  };

  // --- Start & Zurück ---
  const allWarnings = qs.map(q => ({ q, w: getWarnings(q) })).filter(x => x.w.length > 0);
  const startQuiz = async () => {
    if (qs.length === 0) return showToast('Füge zuerst mindestens ein Element hinzu.');
    if (allWarnings.length > 0 && !window.confirm(`${allWarnings.length} Element(e) haben noch offene Hinweise (⚠️ in der Liste). Trotzdem starten?`)) return;
    await flushSave();
    onCreate(qs, allowJokers, { templateId: quizIdRef.current, sidebarMode });
  };
  // Testraum ab einer bestimmten Folie (z.B. um hintere Runden zu testen)
  const startFrom = async (i) => {
    if (!window.confirm(`Testraum ab „${getItemTitle(qs[i])}“ starten? Alles davor wird übersprungen. Zeiten dieses Tests werden nicht gespeichert.`)) return;
    await flushSave();
    onCreate(qs, allowJokers, { templateId: quizIdRef.current, sidebarMode, startIndex: i, isTest: true });
  };
  const goBack = async () => {
    if (!title.trim() && qs.some(q => (q.q || '').trim() || q.imgUrl) && !window.confirm('Dein Quiz hat noch keinen Titel und wurde deshalb nicht gespeichert. Trotzdem verlassen?')) return;
    await flushSave();
    onBack();
  };

  const questionCount = getQuestionTotal(qs);
  const slideCount = qs.filter(q => q.type === 'slide').length;

  const saveLabel = {
    idle: { text: 'Gib einen Titel ein – dann wird automatisch gespeichert', cls: 'text-slate-400' },
    needsTitle: { text: '✏️ Titel fehlt – noch nicht gespeichert', cls: 'text-amber-600' },
    dirty: { text: '● Änderungen …', cls: 'text-slate-400' },
    saving: { text: '⏳ Speichert …', cls: 'text-[#2B4470]' },
    saved: { text: '✓ Gespeichert', cls: 'text-emerald-600' },
    error: { text: '⚠️ Speichern fehlgeschlagen – versuche es erneut', cls: 'text-red-500' },
    tooBig: { text: '⚠️ Quiz zu groß zum Speichern', cls: 'text-red-500' },
  }[saveState];

  // --- Detail-Bereich für das ausgewählte Element ---
  const renderDetail = (q) => {
    const info = getTypeInfo(q.type);
    const warnings = getWarnings(q);
    const isQuestion = !isInfoItem(q);
    const supportsShowAnswers = ['multiple', 'estimation'].includes(q.type);
    const moreBadges = [
      q.timer > 0 && q.type !== 'buzzer' && `⏱ ${q.timer}s`,
      q.type === 'round' && q.jokerRound && '🌟 Joker-Runde',
      q.imgUrl && q.showImg && '📱 Medien aufs Handy',
      supportsShowAnswers && q.showAnswers === false && '🙈 Antworten verborgen',
    ].filter(Boolean);

    return (
      <div className="bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-md">
        {/* Kopfzeile */}
        <div className="flex flex-wrap items-center gap-3 px-6 py-4 border-b border-[#EFE3CC]">
          <button onClick={() => setPicker({ mode: 'change' })} className="flex items-center gap-2 bg-slate-50 hover:bg-amber-50 border border-[#E6D6B8] hover:border-[#D4A12A] px-4 py-2 rounded-xl transition-colors" title="Typ ändern">
            <span className="text-xl">{info.icon}</span>
            <span className="font-bold text-[#14284B]">{info.label}</span>
            <span className="text-xs text-slate-400 ml-1">ändern</span>
          </button>
          <span className="text-sm text-slate-400 font-medium">{selectedIndex + 1} von {qs.length}{isQuestion && ` · Frage ${getQuestionNumber(qs, selectedIndex)}`}</span>
          {isQuestion && <button onClick={() => setSwapKey(q._key)} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-[#F8EFDF] text-[#14284B] hover:bg-[#F0E3C8]" title="Diese Frage per KI-Prompt ersetzen">🔁 Mit KI tauschen</button>}
          <div className="ml-auto flex gap-1">
            <button onClick={() => moveItem(q._key, -1)} disabled={selectedIndex === 0} className="p-2 rounded-lg text-slate-400 hover:bg-[#F8EFDF] disabled:opacity-30" title="Nach oben"><ArrowUp size={18}/></button>
            <button onClick={() => moveItem(q._key, 1)} disabled={selectedIndex === qs.length - 1} className="p-2 rounded-lg text-slate-400 hover:bg-[#F8EFDF] disabled:opacity-30" title="Nach unten"><ArrowDown size={18}/></button>
            <button onClick={() => duplicateItem(q._key)} className="p-2 rounded-lg text-slate-400 hover:bg-[#F8EFDF] hover:text-[#14284B]" title="Duplizieren"><Copy size={18}/></button>
            <button onClick={() => deleteItem(q._key)} className="p-2 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-500" title="Löschen"><Trash2 size={18}/></button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {warnings.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-sm">
              {warnings.map(w => <div key={w}>⚠️ {w}</div>)}
            </div>
          )}

          {/* Titel / Frage */}
          {q.type === 'roundEnd' ? (
            <p className="text-sm text-slate-600 bg-emerald-50 rounded-xl p-4">🏁 <b>Rundenabschluss:</b> Zeigt „Das war: {(() => { const r = qs.slice(0, selectedIndex).map(x => x.type).lastIndexOf('round'); return r >= 0 ? (qs[r].q || 'Runde') : '…'; })()}“ und wie viele Fragen gespielt wurden. Mit jedem Klick deckst du die nächsten Punkte auf. Titel und Zahlen kommen automatisch aus der Runde.</p>
          ) : (
          <div>
            <FieldLabel>{q.type === 'round' ? `Name der Runde ${getRoundNumber(qs, selectedIndex)}` : q.type === 'slide' ? ({ quote: 'Fun Fact / Zitat', pause: 'Überschrift (z.B. Kurze Pause)', image: 'Titel (nur für dich in der Regie)', rules: 'Überschrift (z.B. Die Regeln)' }[getSlideLayout(q)] || 'Überschrift') : q.type === 'break' ? 'Überschrift' : q.type === 'step' ? 'Kategorie / Hauptfrage' : 'Frage'}</FieldLabel>
            <textarea rows={isInfoItem(q) ? 1 : 2}
              placeholder={q.type === 'round' ? 'z.B. Geografie' : q.type === 'break' ? 'z.B. Zwischenstand nach Runde 1' : q.type === 'slide' ? "z.B. 'Regeln Runde 2' – erscheint in der Regie-Vorschau" : q.type === 'step' ? "z.B. 'Wer bin ich?'" : q.type === 'buzzer' ? 'Frage (oder leer lassen für eine reine Buzzer-Runde)' : 'Wie lautet deine Frage?'}
              className="w-full bg-slate-50 p-4 rounded-2xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] focus:bg-[#FFFBF3] text-xl font-bold text-[#14284B] resize-none"
              value={q.q} onChange={e => updateItem(q._key, { q: e.target.value })} />
          </div>
          )}

          {q.type === 'round' && (
            <p className="text-sm text-slate-500 bg-indigo-50 rounded-xl p-4">🎬 Erscheint als große Startfolie: <b>RUNDE {getRoundNumber(qs, selectedIndex)}</b> + Name. Optional mit Untertitel und Regeln als Anker-Punkte.</p>
          )}

          {/* Folie: Vorlage wählen & ausfüllen */}
          {q.type === 'slide' && (
            <div>
              <FieldLabel>Vorlage</FieldLabel>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {SLIDE_LAYOUTS.map(l => {
                  const active = getSlideLayout(q) === l.key;
                  return (
                    <button key={l.key} onClick={() => updateItem(q._key, { slideLayout: l.key, showCaptain: ['title', 'pause'].includes(l.key) })}
                      className={`text-left p-3 rounded-2xl border-2 transition-all ${active ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-[#FFFBF3] hover:border-[#C9A96A]'}`}>
                      <div className="text-xl">{l.icon}</div>
                      <div className="font-bold text-[#14284B] text-sm">{l.label}</div>
                      <div className="text-[11px] text-slate-400 leading-snug">{l.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {q.type === 'roundEnd' && (
            <div className="space-y-3">
              <FieldLabel>Was soll per Klick aufgedeckt werden?</FieldLabel>
              <Toggle checked={q.endHighlights !== false} onChange={v => updateItem(q._key, { endHighlights: v })} label="✨ Runden-Highlights" hint="🏆 Rundensieger · 🧠 Härteste Nuss · 🎯 Leichtester Fang · 🌟 Joker (nur bei Joker-Runden)" />
              <Toggle checked={q.endRoundRank !== false} onChange={v => updateItem(q._key, { endRoundRank: v })} label="🏁 Rundenwertung" hint="Punkte nur aus dieser Runde" />
              <Toggle checked={!!q.endTotal} onChange={v => updateItem(q._key, { endTotal: v })} label="⚓ Gesamtstand" hint="Ersetzt am Ende die Rundenwertung – dann brauchst du keinen extra Zwischenstand" />
              <p className="text-xs text-slate-400">Alles aus: Die Folie zeigt nur „Das war …“ – für einen schnellen Übergang.</p>
              <div className="grid sm:grid-cols-2 gap-4 bg-slate-50 rounded-2xl p-4">
                <div>
                  <FieldLabel>Hintergrund</FieldLabel>
                  <div className="flex gap-2">
                    {Object.entries(SLIDE_THEMES).map(([k, th]) => (
                      <button key={k} onClick={() => updateItem(q._key, { slideBg: k })} className={`flex items-center gap-2 px-3 py-2 rounded-xl border-2 text-sm font-bold ${(q.slideBg || 'navy') === k ? 'border-[#D4A12A]' : 'border-transparent'}`}>
                        <span className="w-5 h-5 rounded-full border border-slate-200" style={{ background: th.bg }}></span>{th.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <Toggle checked={q.showCaptain !== false} onChange={v => updateItem(q._key, { showCaptain: v })} label="🧑‍✈️ Kapitän zeigen" hint="Nur auf der ersten Ansicht „Das war …“" />
                  {q.showCaptain !== false && (
                    <input className="w-full bg-[#FFFBF3] p-2 rounded-lg border border-[#E6D6B8] text-sm outline-none focus:border-[#D4A12A]" placeholder="Sprechblase (optional), z.B. Stark gespielt!" value={q.captainText || ''} onChange={e => updateItem(q._key, { captainText: e.target.value })} />
                  )}
                </div>
              </div>
              {!qs.slice(0, selectedIndex).some(x => x.type === 'round') && <p className="text-sm text-amber-700 bg-amber-50 rounded-xl p-3">⚠️ Diese Folie steht vor der ersten Runde – schieb sie ans Ende einer Runde.</p>}
            </div>
          )}

          {isSlideLike(q) && q.type !== 'roundEnd' && (() => {
            const lay = getSlideLayout(q);
            const bullets = q.slideBullets && q.slideBullets.length ? q.slideBullets : ['', '', ''];
            return (
              <div className="space-y-4">
                {(lay === 'image' || lay === 'imageText') && (
                  <div>
                    <FieldLabel>{lay === 'image' ? 'Bild der Folie' : 'Bild links'}</FieldLabel>
                    <ImageInput variant="large" value={q.imgUrl} onChange={v => updateItem(q._key, { imgUrl: v })} />
                  </div>
                )}

                {lay !== 'image' && (
                  <div>
                    <FieldLabel>{{ title: 'Untertitel', round: 'Untertitel (optional)', imageText: 'Text', quote: 'Quelle / Zusatz (optional)', pause: 'Text unter dem Countdown (optional)', rules: '' }[lay] || 'Text'}</FieldLabel>
                    {lay !== 'rules' && (
                      <textarea className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] resize-none h-20 outline-none focus:border-[#D4A12A]"
                        placeholder={{ title: 'z.B. Heute: 6 Runden, 1 Kapitän und jede Menge Spaß', round: 'z.B. Alles rund um Hamburg', imageText: 'Was soll neben dem Bild stehen?', quote: 'z.B. Quelle oder „Fun Fact“', pause: 'z.B. Getränke holen – um 21:15 geht\'s weiter!' }[lay] || ''}
                        value={q.note || ''} onChange={e => updateItem(q._key, { note: e.target.value })} />
                    )}
                  </div>
                )}

                {(lay === 'rules' || lay === 'round') && (
                  <div className="space-y-2">
                    <FieldLabel>{lay === 'rules' ? '⚓ Punkte (bis zu 10)' : '⚓ Regeln der Runde (optional, bis zu 10)'}</FieldLabel>
                    {bullets.map((b, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-[#D4A12A]">⚓</span>
                        <input className="flex-1 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" placeholder={`Punkt ${i + 1}`} value={b}
                          onChange={e => updateItem(q._key, { slideBullets: bullets.map((x, xi) => xi === i ? e.target.value : x) })} />
                        <button onClick={() => { const n = [...bullets]; if (i > 0) { [n[i - 1], n[i]] = [n[i], n[i - 1]]; updateItem(q._key, { slideBullets: n }); } }} disabled={i === 0} className="p-2 text-slate-400 hover:text-[#14284B] disabled:opacity-25"><ArrowUp size={16}/></button>
                        <button onClick={() => { const n = [...bullets]; if (i < n.length - 1) { [n[i + 1], n[i]] = [n[i], n[i + 1]]; updateItem(q._key, { slideBullets: n }); } }} disabled={i === bullets.length - 1} className="p-2 text-slate-400 hover:text-[#14284B] disabled:opacity-25"><ArrowDown size={16}/></button>
                        <button onClick={() => updateItem(q._key, { slideBullets: bullets.filter((_, xi) => xi !== i) })} disabled={bullets.length <= 1} className="p-2 text-slate-300 hover:text-red-500 disabled:opacity-25"><Trash2 size={16}/></button>
                      </div>
                    ))}
                    {bullets.length < 10 && (
                      <button onClick={() => updateItem(q._key, { slideBullets: [...bullets, ''] })} className="text-sm text-[#14284B] font-bold hover:text-[#0E1D38] flex items-center gap-1"><Plus size={16}/> Punkt hinzufügen</button>
                    )}
                    {lay === 'rules' && <Toggle checked={q.revealBullets} onChange={v => updateItem(q._key, { revealBullets: v })} label="👆 Punkte einzeln per Klick aufdecken" hint="Wie in PowerPoint: jeder Klick zeigt den nächsten Punkt" />}
                  </div>
                )}

                {lay === 'pause' && (
                  <div className="flex items-center gap-3">
                    <FieldLabel>⏱ Countdown</FieldLabel>
                    <input type="number" min="0" max="120" className="w-24 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.pauseMinutes ?? 10} onChange={e => updateItem(q._key, { pauseMinutes: Math.max(0, parseInt(e.target.value) || 0) })} />
                    <span className="text-xs text-slate-400">Minuten (0 = ohne Countdown)</span>
                  </div>
                )}

                {lay !== 'image' && (
                  <div className="grid sm:grid-cols-2 gap-4 bg-slate-50 rounded-2xl p-4">
                    <div>
                      <FieldLabel>Hintergrund</FieldLabel>
                      <div className="flex gap-2">
                        {Object.entries(SLIDE_THEMES).map(([k, th]) => (
                          <button key={k} onClick={() => updateItem(q._key, { slideBg: k })} className={`flex items-center gap-2 px-3 py-2 rounded-xl border-2 text-sm font-bold ${(q.slideBg || 'navy') === k ? 'border-[#D4A12A]' : 'border-transparent'}`} style={{ background: '#fff' }}>
                            <span className="w-5 h-5 rounded-full border border-slate-200" style={{ background: th.bg }}></span>{th.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Toggle checked={q.showCaptain !== false} onChange={v => updateItem(q._key, { showCaptain: v })} label="🧑‍✈️ Kapitän zeigen" />
                      {q.showCaptain !== false && (
                        <input className="w-full bg-[#FFFBF3] p-2 rounded-lg border border-[#E6D6B8] text-sm outline-none focus:border-[#D4A12A]" placeholder="Sprechblase (optional), z.B. Moin!" value={q.captainText || ''} onChange={e => updateItem(q._key, { captainText: e.target.value })} />
                      )}
                    </div>
                  </div>
                )}

                <Toggle checked={q.showImg} onChange={v => updateItem(q._key, { showImg: v })} label="📱 Folie auch auf den Handys zeigen" hint="Sonst steht dort „Schau nach vorne!“" />
              </div>
            );
          })()}

          {['flags', 'hering', 'seagull'].includes(q.type) && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                {q.type === 'flags' && (
                  <>
                    <div>
                      <FieldLabel>🚩 Start mit</FieldLabel>
                      <div className="flex items-center gap-2"><input type="number" min="2" max="6" className="w-24 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.flagStart || 3} onChange={e => updateItem(q._key, { flagStart: Math.min(6, Math.max(2, parseInt(e.target.value) || 3)) })} /><span className="text-sm text-slate-500">Flaggen, dann jede Runde eine mehr</span></div>
                    </div>
                    <div>
                      <FieldLabel>🎌 Verschiedene Flaggen</FieldLabel>
                      <select className="w-full bg-slate-50 p-2 rounded-lg border border-[#E6D6B8]" value={Number(q.flagCount) === 6 ? 6 : 8} onChange={e => updateItem(q._key, { flagCount: Number(e.target.value) })}>
                        <option value={6}>6 Flaggen (leichter)</option><option value={8}>8 Flaggen</option>
                      </select>
                    </div>
                  </>
                )}
                {q.type === 'hering' && (
                  <div>
                    <FieldLabel>⏱️ Spieldauer</FieldLabel>
                    <div className="flex items-center gap-2"><input type="number" min="15" max="60" className="w-24 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.heringSeconds || 30} onChange={e => updateItem(q._key, { heringSeconds: Math.min(60, Math.max(15, parseInt(e.target.value) || 30)) })} /><span className="text-sm text-slate-500">Sekunden</span></div>
                  </div>
                )}
                {q.type !== 'hering' && (
                  <div>
                    <FieldLabel>🔁 Versuche pro Handy</FieldLabel>
                    <div className="flex items-center gap-2"><input type="number" min="1" max="5" className="w-24 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.arcadeAttempts || 2} onChange={e => updateItem(q._key, { arcadeAttempts: Math.min(5, Math.max(1, parseInt(e.target.value) || 2)) })} /><span className="text-sm text-slate-500">der beste zählt</span></div>
                  </div>
                )}
              </div>
              <p className="text-sm text-slate-500 bg-slate-50 rounded-xl p-4">
                {q.type === 'flags' ? '🚩 Jedes Handy zeigt eine Flaggenfolge, die Teams tippen sie nach – jede Runde kommt eine Flagge dazu. Gezählt wird die längste richtig nachgetippte Folge.' : q.type === 'hering' ? '🐟 Heringe tauchen kurz auf und müssen angetippt werden (+1), Krabben kosten 2 Punkte. Es wird mit der Zeit schneller.' : '🕊️ Die Möwe flattert bei jedem Tippen. Jede passierte Lücke zwischen den Dalben zählt – es wird nach und nach enger und schneller.'}
                {' '}Alle Teams spielen dieselbe Folge, der beste Wert pro Team zählt. Während des Spiels siehst du auf dem Beamer eine Live-Bestenliste; die drei besten Teams bekommen 3 · 2 · 1 Punkte.
              </p>
            </div>
          )}

          {q.type === 'glasen' && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <FieldLabel>🎯 Zielzeit</FieldLabel>
                  <div className="flex items-center gap-2"><input type="number" min="3" max="60" className="w-24 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.glasenTarget || 10} onChange={e => updateItem(q._key, { glasenTarget: Math.min(60, Math.max(3, parseInt(e.target.value) || 10)) })} /><span className="text-sm text-slate-500">Sekunden</span></div>
                </div>
                <div>
                  <FieldLabel>👀 Uhr sichtbar für</FieldLabel>
                  <div className="flex items-center gap-2"><input type="number" min="0" max="20" className="w-24 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.glasenVisible ?? 3} onChange={e => updateItem(q._key, { glasenVisible: Math.max(0, parseInt(e.target.value) || 0) })} /><span className="text-sm text-slate-500">Sekunden, danach blind</span></div>
                </div>
              </div>
              <p className="text-sm text-slate-500 bg-slate-50 rounded-xl p-4">🔔 Du gibst das Spiel frei, jedes Team startet und stoppt seine Uhr selbst – ein Versuch pro Gerät. Bei mehreren Geräten zählt der beste Versuch des Teams. Die drei Teams, die am nächsten dran sind, bekommen 3, 2 und 1 Punkt.</p>
            </div>
          )}

          {q.type === 'quest' && (() => {
            const stages = q.questStages || [];
            // immer auf dem neuesten Stand ändern (z.B. wenn ein Bild-Upload erst später fertig wird)
            const setStages = (fn) => setQs(prev => prev.map(x => x._key === q._key ? { ...x, questStages: fn(JSON.parse(JSON.stringify(x.questStages || []))) } : x));
            return (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-2 bg-gradient-to-r from-[#14284B] to-[#1E3A66] text-[#F4E9D4] rounded-2xl p-3">
                  <span className="text-sm font-bold px-1 flex-1 min-w-[180px]">🤖 Mit KI befüllen</span>
                  <button onClick={() => setQuestAI({ mode: 'prompt', key: q._key })} className="bg-[#D4A12A] text-white px-4 py-2 rounded-xl font-bold text-sm">✨ KI-Vorlage kopieren</button>
                  {stages.some(st => (st.riddles || []).some(r => (r.text || '').trim() || (r.answers || '').trim())) && <button onClick={() => setQuestAI({ mode: 'revise', key: q._key })} className="bg-[#F4E9D4] text-[#14284B] px-4 py-2 rounded-xl font-bold text-sm">🔁 Mit KI überarbeiten</button>}
                  <button onClick={() => setQuestAI({ mode: 'import', key: q._key })} className="border border-[#F4E9D4]/50 px-4 py-2 rounded-xl font-bold text-sm hover:bg-white/10">📥 Quest einfügen</button>
                </div>
                <div>
                  <FieldLabel>Einleitung (optional, steht auf dem Beamer)</FieldLabel>
                  <textarea className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] resize-none h-16 outline-none focus:border-[#D4A12A]" placeholder="z.B. Eine Flaschenpost ist angespült worden – könnt ihr ihr Geheimnis lüften?" value={q.note || ''} onChange={e => updateItem(q._key, { note: e.target.value })} />
                </div>
                <div className="grid sm:grid-cols-3 gap-4 bg-slate-50 rounded-2xl p-4">
                  <div>
                    <FieldLabel>⏱ Zeitlimit</FieldLabel>
                    <div className="flex items-center gap-2"><input type="number" min="1" max="90" className="w-20 bg-white p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.questMinutes || 10} onChange={e => updateItem(q._key, { questMinutes: Math.min(90, Math.max(1, parseInt(e.target.value) || 10)) })} /><span className="text-sm text-slate-500">Minuten</span></div>
                  </div>
                  <div>
                    <FieldLabel>💡 Hinweise</FieldLabel>
                    <select className="w-full bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm font-medium" value={q.questHintMode || 'time'} onChange={e => updateItem(q._key, { questHintMode: e.target.value })}>
                      <option value="time">Team-Sperre (alles zu)</option>
                      <option value="points">kosten Punkte</option>
                      <option value="none">keine Hinweise</option>
                    </select>
                    {(q.questHintMode || 'time') === 'time' && <div className="flex items-center gap-2 mt-2"><input type="number" min="5" max="300" className="w-20 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center text-sm" value={q.questHintSeconds || 30} onChange={e => updateItem(q._key, { questHintSeconds: Math.max(5, parseInt(e.target.value) || 30) })} /><span className="text-xs text-slate-500">Sek. Sperre</span></div>}
                    {q.questHintMode === 'points' && <div className="flex items-center gap-2 mt-2"><input type="number" min="0" max="10" className="w-20 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center text-sm" value={q.questHintPoints || 1} onChange={e => updateItem(q._key, { questHintPoints: Math.max(0, parseInt(e.target.value) || 0) })} /><span className="text-xs text-slate-500">Punkt(e) Abzug</span></div>}
                  </div>
                  <div>
                    <FieldLabel>🏆 Bonus</FieldLabel>
                    <select className="w-full bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm font-medium" value={getQuestBonusMode(q)} onChange={e => updateItem(q._key, { questBonusMode: e.target.value, questBonus: e.target.value !== 'off' })}>
                      {QUEST_BONUS_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                    <p className="text-xs text-slate-500 mt-2">{QUEST_BONUS_MODES.find(m => m.value === getQuestBonusMode(q))?.hint || 'Nur für Teams, die alles lösen'}</p>
                  </div>
                </div>

                {stages.map((st, si) => (
                  <div key={si} className="border-2 border-[#E6D6B8] rounded-2xl overflow-hidden">
                    <div className="flex items-center gap-3 bg-[#14284B] text-[#F4E9D4] px-4 py-3">
                      <span className="text-xl">{si === stages.length - 1 ? '💰' : '🏝️'}</span>
                      <input className="flex-1 bg-transparent font-bold outline-none placeholder:text-[#8C9BB5]" placeholder={`Stage ${si + 1}`} value={st.name || ''} onChange={e => setStages(s => { s[si].name = e.target.value; return s; })} />
                      <span className="text-xs opacity-70">{(st.riddles || []).length} Rätsel</span>
                      {stages.length > 1 && <button onClick={() => { if (window.confirm(`„${st.name || `Stage ${si + 1}`}“ mit allen Rätseln löschen?`)) setStages(s => s.filter((_, i) => i !== si)); }} className="p-1 opacity-60 hover:opacity-100" title="Stage löschen"><Trash2 size={16}/></button>}
                    </div>
                    <div className="p-3 space-y-3">
                      {(st.riddles || []).map((r, ri) => (
                        <RiddleCard key={r.id || ri} initialOpen={!r.answers && !r.text} number={ri + 1} title={`${getRiddleKind(r) === 'slide' ? '🧩 ' : getRiddleKind(r) === 'grid' ? '🔢 ' : ''}${r.title || `Rätsel ${ri + 1}`}`} warn={!isRiddlePlayable(r)} points={r.points ?? 2}>
                            <div className="flex flex-wrap gap-1.5">
                              {RIDDLE_TYPES.map(t => (
                                <button key={t.value} onClick={() => setStages(s => { const x = s[si].riddles[ri]; x.kind = t.value; if (t.value === 'grid' && !x.grid) x.grid = makeGrid(3); if (t.value === 'slide' && !x.slideSize) x.slideSize = 3; return s; })}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${getRiddleKind(r) === t.value ? 'bg-[#14284B] text-[#F4E9D4] border-[#14284B]' : 'bg-white text-slate-500 border-[#E6D6B8]'}`}>{t.icon} {t.label}</button>
                              ))}
                            </div>
                            <input className="w-full bg-white p-2.5 rounded-lg border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" placeholder="Titel (z.B. Das Logbuch)" value={r.title || ''} onChange={e => setStages(s => { s[si].riddles[ri].title = e.target.value; return s; })} />
                            <textarea className="w-full bg-white p-2.5 rounded-lg border border-[#E6D6B8] outline-none focus:border-[#D4A12A] resize-none h-24" placeholder={getRiddleKind(r) === 'slide' ? 'Text über dem Puzzle (optional), z.B. „Setzt die Seekarte wieder zusammen!“' : getRiddleKind(r) === 'grid' ? 'Text über dem Zahlengitter (optional), z.B. „Der Kapitän hat die Ladeliste verschmiert …“' : 'Rätseltext – was sollen die Teams herausfinden?'} value={r.text || ''} onChange={e => setStages(s => { s[si].riddles[ri].text = e.target.value; return s; })} />
                            {r.imgIdea && <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-sm text-[#14284B]"><span>🖼️</span><span className="flex-1"><b>Bildidee:</b> {r.imgIdea}</span>{r.imgUrl && <button onClick={() => setStages(s => { delete s[si].riddles[ri].imgIdea; return s; })} className="text-xs font-bold text-slate-400 hover:text-slate-600" title="Erledigt – Notiz entfernen">✓</button>}</div>}
                            {getRiddleKind(r) === 'slide' && (
                              <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3 space-y-2">
                                <div className="text-xs font-bold text-[#14284B]">🧩 Bild fürs Puzzle (wird quadratisch zugeschnitten)</div>
                                <select className="bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm font-semibold" value={r.slideSize === 4 ? 4 : 3} onChange={e => setStages(s => { s[si].riddles[ri].slideSize = Number(e.target.value); return s; })}>
                                  <option value={3}>3 × 3 Teile (ca. 1–2 Minuten)</option><option value={4}>4 × 4 Teile (deutlich kniffliger)</option>
                                </select>
                              </div>
                            )}
                            {getRiddleKind(r) === 'grid' ? (
                              <GridEditor grid={r.grid} onChange={g => setStages(s => { s[si].riddles[ri].grid = g; return s; })} />
                            ) : (
                              <ImageInput value={r.imgUrl} onChange={v => setStages(s => { s[si].riddles[ri].imgUrl = v; return s; })} />
                            )}
                            <div className="grid sm:grid-cols-[1fr_6rem] gap-3">
                              <div>
                                {getRiddleKind(r) !== 'text' && <div className="text-xs font-bold text-slate-500 mb-1">{getRiddleKind(r) === 'slide' ? 'Lösungswort nach dem Puzzle (optional – z.B. ein Wort, das auf dem Bild steht)' : 'Frage nach dem Gitter (optional – z.B. „Welche Zahl steht in der Mitte?“ im Text)'}</div>}
                                <input className="w-full bg-white p-2.5 rounded-lg border-2 border-emerald-200 outline-none focus:border-emerald-500 font-bold" placeholder={getRiddleKind(r) === 'text' ? 'Lösung (mehrere mit | trennen, z.B. Michel | St. Michaelis)' : 'Leer lassen = gelöst, sobald das Puzzle fertig ist'} value={r.answers || ''} onChange={e => setStages(s => { s[si].riddles[ri].answers = e.target.value; return s; })} />
                                <span className="text-[11px] text-slate-400">{r.exact ? 'Exakt: nur Groß/klein, Umlaute, Leer- & Satzzeichen sind egal – keine Tippfehler.' : 'Groß/klein, Umlaute, Artikel & kleine Tippfehler sind egal. Zahlen müssen immer exakt stimmen.'}</span>
                                <label className="flex items-center gap-2 mt-1 text-xs font-bold text-slate-500 cursor-pointer"><input type="checkbox" checked={!!r.exact} onChange={e => setStages(s => { s[si].riddles[ri].exact = e.target.checked; return s; })} /> 🔒 Exakt prüfen (keine Tippfehler erlauben)</label>
                                <label className="flex items-center gap-2 mt-1 text-xs font-bold text-slate-500 cursor-pointer" title="Sinnvoll, wenn die möglichen Antworten im Rätsel stehen"><input type="checkbox" checked={!!r.slowGuess} onChange={e => setStages(s => { s[si].riddles[ri].slowGuess = e.target.checked; return s; })} /> 🎯 Raten bremsen (falsche Antwort sperrt dieses Rätsel 10 → 20 → 30 s)</label>
                              </div>
                              <div className="flex items-center gap-1"><input type="number" min="0" max="20" className="w-14 bg-white p-2 rounded-lg border border-[#E6D6B8] text-center" value={r.points ?? 2} onChange={e => setStages(s => { s[si].riddles[ri].points = Math.max(0, parseInt(e.target.value) || 0); return s; })} /><span className="text-xs text-slate-500">Pkt</span></div>
                            </div>
                            <input className="w-full bg-white p-2.5 rounded-lg border border-[#E6D6B8] outline-none focus:border-[#D4A12A] text-sm" placeholder="💡 Hinweis (optional)" value={r.hint || ''} onChange={e => setStages(s => { s[si].riddles[ri].hint = e.target.value; return s; })} />
                            <div className="flex justify-end">
                              <button onClick={() => setStages(s => { s[si].riddles = s[si].riddles.filter((_, i) => i !== ri); return s; })} disabled={(st.riddles || []).length <= 1} className="text-xs text-slate-400 hover:text-red-500 font-bold flex items-center gap-1 disabled:opacity-30"><Trash2 size={14}/> Rätsel löschen</button>
                            </div>
                        </RiddleCard>
                      ))}
                      {(st.riddles || []).length < 8 && (
                        <button onClick={() => setStages(s => { s[si].riddles = [...(s[si].riddles || []), makeRiddle()]; return s; })} className="text-sm text-[#14284B] font-bold hover:text-[#D4A12A] flex items-center gap-1"><Plus size={16}/> Rätsel hinzufügen</button>
                      )}
                    </div>
                  </div>
                ))}
                {stages.length < 6 && (
                  <button onClick={() => setStages(s => [...s, makeStage(s.length + 1)])} className="w-full border-2 border-dashed border-[#DCC7A0] rounded-2xl py-3 text-[#14284B] font-bold hover:border-[#D4A12A]">+ Stage hinzufügen</button>
                )}
                <p className="text-sm text-slate-500 bg-slate-50 rounded-xl p-4">🍾 In jeder Stage wählen die Teams frei, welches Rätsel sie lösen. Erst wenn alle Rätsel einer Stage gelöst sind, öffnet sich die nächste. Punkte gibt es pro Rätsel, dazu optional den Bonus für die schnellsten Teams.</p>
              </div>
            );
          })()}

          {q.type === 'regatta' && (
            <div className="space-y-4">
              <div>
                <FieldLabel>Modus</FieldLabel>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[['rhythm', '🥁 Im Takt rudern', 'Ein Ring pulsiert im Ruder-Takt (wird zum Ende schneller). Nur saubere Schläge zählen voll, Hämmern bremst.'], ['speed', '⚡ So schnell wie möglich', 'Jeder Tipp ist ein Ruderschlag – schnelle Daumen gewinnen.']].map(([k, label, desc]) => (
                    <button key={k} onClick={() => updateItem(q._key, { regattaMode: k })} className={`text-left p-4 rounded-2xl border-2 transition-all ${(q.regattaMode || 'rhythm') === k ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-[#FFFBF3] hover:border-[#C9A96A]'}`}>
                      <div className="font-bold text-[#14284B]">{label}</div>
                      <div className="text-xs text-slate-500 mt-1 leading-snug">{desc}</div>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <FieldLabel>⏱ Dauer</FieldLabel>
                <input type="number" min="10" max="60" className="w-24 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.regattaSeconds || 20} onChange={e => updateItem(q._key, { regattaSeconds: Math.min(60, Math.max(10, parseInt(e.target.value) || 20)) })} />
                <span className="text-xs text-slate-400">Sekunden (10–60)</span>
              </div>
              <p className="text-sm text-slate-500 bg-slate-50 rounded-xl p-4">🚣 Du startest das Rennen auf dem Beamer mit „Start!“, dann läuft ein 3-2-1-Countdown. Pro Team zählt der Durchschnitt aller Ruderer. Platz 1–3 bekommen 3, 2 und 1 Punkt fürs Team.</p>
            </div>
          )}

          {q.type === 'break' && (
            <p className="text-sm text-slate-500 bg-slate-50 rounded-xl p-4">Auf dem Beamer erscheint das aktuelle Team-Ranking, auf den Handys der eigene Platz.</p>
          )}

          {/* Medien */}
          {isQuestion && (
            <div>
              <FieldLabel>{q.type === 'zoom' ? 'Bild für den Zoom' : 'Bild, Video oder Audio (optional)'}</FieldLabel>
              <ImageInput value={q.imgUrl} onChange={v => updateItem(q._key, { imgUrl: v })} />
              {q.imgUrl && getMediaType(q.imgUrl) === 'image' && (
                <QuizImage src={q.imgUrl} className="mt-3 max-h-40 rounded-xl border border-[#E6D6B8] bg-slate-50 object-contain" placeholderClassName="mt-3 h-24 w-40 rounded-xl bg-slate-50 animate-pulse" />
              )}
            </div>
          )}

          {/* Multiple Choice */}
          {q.type === 'swarm' && (
            <div className="space-y-5">
              <div className="bg-[#F4E9D4]/60 border border-[#E6D6B8] rounded-2xl p-4 text-sm text-[#14284B]">
                🐟 <b>So funktioniert's:</b> Es gibt keine richtige Antwort. Die Teams tippen, was die <b>meisten anderen</b> sagen. Gleiche Antworten werden automatisch zu Schwärmen gruppiert (kleine Tippfehler egal) – bei der Auflösung kannst du Schwärme noch zusammenlegen.
              </div>
              <div>
                <FieldLabel>Wie antworten die Teams?</FieldLabel>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[['text', '✍️ Freitext', 'z.B. „Nennt etwas, das man im Hafen sieht“'], ['choice', '🔘 Auswahl', 'Du gibst bis zu 6 Möglichkeiten vor']].map(([v, l, h]) => (
                    <button key={v} onClick={() => updateItem(q._key, { swarmMode: v })} className={`text-left p-3 rounded-xl border-2 ${(q.swarmMode || 'text') === v ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-white'}`}>
                      <div className="font-bold text-[#14284B]">{l}</div><div className="text-xs text-slate-500">{h}</div>
                    </button>
                  ))}
                </div>
              </div>
              {q.swarmMode === 'choice' && (
                <div>
                  <FieldLabel>Auswahlmöglichkeiten</FieldLabel>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {(q.options || []).map((o, oi) => (
                      <div key={oi} className="flex items-center gap-2 p-2 rounded-xl border border-[#E6D6B8] bg-slate-50">
                        <span className="w-8 h-8 rounded-lg bg-[#14284B] text-[#D4A12A] font-black flex items-center justify-center flex-shrink-0">{'ABCDEF'[oi]}</span>
                        <input className="bg-transparent w-full text-[#14284B] outline-none font-medium" placeholder={`Möglichkeit ${'ABCDEF'[oi]}`} value={o} onChange={e => updateItem(q._key, { options: q.options.map((x, xi) => xi === oi ? e.target.value : x) })} />
                        {q.options.length > 2 && <button onClick={() => updateItem(q._key, { options: q.options.filter((_, xi) => xi !== oi) })} className="text-slate-300 hover:text-red-500 px-1" title="Entfernen">✕</button>}
                      </div>
                    ))}
                  </div>
                  {(q.options || []).length < 6 && <button onClick={() => updateItem(q._key, { options: [...(q.options || []), ''] })} className="mt-2 text-sm font-bold text-[#14284B]">＋ Möglichkeit hinzufügen</button>}
                </div>
              )}
              <div className="bg-[#F4E9D4]/50 border border-dashed border-[#DCC7A0] rounded-2xl p-4 space-y-3">
                <FieldLabel>🎙️ Vorab-Stimmen (optional)</FieldLabel>
                <p className="text-xs text-slate-500 -mt-1">Deine eigene Meinung und die von weiteren Befragten (z.B. Familie, Freunde). Sie zählen im Schwarm mit, bekommen aber keine Punkte. Bei der Auflösung erscheinen sie mit 🎙️.</p>
                {(q.swarmVoters || []).map((v, vi) => (
                  <div key={v.id || vi} className="flex flex-wrap items-center gap-2">
                    <input className="w-40 bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm font-semibold" placeholder="Name" value={v.name || ''} onChange={e => updateItem(q._key, { swarmVoters: q.swarmVoters.map((x, xi) => xi === vi ? { ...x, name: e.target.value } : x) })} />
                    {q.swarmMode === 'choice' ? (
                      <select className="flex-1 min-w-[160px] bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm" value={v.answer ?? ''} onChange={e => updateItem(q._key, { swarmVoters: q.swarmVoters.map((x, xi) => xi === vi ? { ...x, answer: e.target.value === '' ? '' : Number(e.target.value) } : x) })}>
                        <option value="">– Antwort wählen –</option>
                        {(q.options || []).map((o, oi) => (o || '').trim() && <option key={oi} value={oi}>{'ABCDEF'[oi]}: {o}</option>)}
                      </select>
                    ) : (
                      <input className="flex-1 min-w-[160px] bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm" placeholder="Antwort" value={v.answer || ''} onChange={e => updateItem(q._key, { swarmVoters: q.swarmVoters.map((x, xi) => xi === vi ? { ...x, answer: e.target.value } : x) })} />
                    )}
                    <button onClick={() => updateItem(q._key, { swarmVoters: q.swarmVoters.filter((_, xi) => xi !== vi) })} className="text-slate-300 hover:text-red-500 px-1" title="Entfernen">✕</button>
                  </div>
                ))}
                {(q.swarmVoters || []).length < 10 && (
                  <button onClick={() => updateItem(q._key, { swarmVoters: [...(q.swarmVoters || []), { id: Math.random().toString(36).slice(2, 8), name: (q.swarmVoters || []).length ? '' : 'Quizmaster', answer: '' }] })} className="text-sm font-bold text-[#14284B]">＋ {(q.swarmVoters || []).length ? 'Weitere Person' : 'Meine Meinung hinzufügen'}</button>
                )}
              </div>
              <div>
                <FieldLabel>Punkte</FieldLabel>
                <select className="w-full bg-white p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] font-medium" value={q.swarmScoring || 'ranked'} onChange={e => updateItem(q._key, { swarmScoring: e.target.value })}>
                  {SWARM_SCORING.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
                <p className="text-xs text-slate-500 mt-1">{SWARM_SCORING.find(m => m.value === (q.swarmScoring || 'ranked'))?.hint}</p>
                {q.swarmScoring === 'top' && (
                  <label className="flex items-center gap-3 mt-3 text-sm font-semibold text-[#14284B]">Punkte für den größten Schwarm:
                    <input type="number" min="1" max="20" className="w-20 bg-white p-2 rounded-lg border border-[#E6D6B8]" value={q.swarmTopPoints || 3} onChange={e => updateItem(q._key, { swarmTopPoints: Math.max(1, Math.min(20, parseInt(e.target.value) || 1)) })} />
                  </label>
                )}
              </div>
            </div>
          )}

          {q.type === 'multiple' && (
            <div>
              <FieldLabel>Antworten – klicke auf den Buchstaben der richtigen</FieldLabel>
              <div className="grid sm:grid-cols-2 gap-3">
                {(q.options || []).map((o, oi) => {
                  const isRight = Number(q.correctIndex) === oi;
                  return (
                    <div key={oi} className={`flex items-center gap-3 p-2 rounded-2xl border-2 transition-colors ${isRight ? 'border-emerald-400 bg-emerald-50' : 'border-[#E6D6B8] bg-slate-50'}`}>
                      <button onClick={() => updateItem(q._key, { correctIndex: oi })} className={`w-10 h-10 rounded-xl font-black flex-shrink-0 transition-colors ${isRight ? 'bg-emerald-500 text-white' : 'bg-[#FFFBF3] text-slate-400 border border-[#E6D6B8] hover:border-emerald-400'}`} title="Als richtige Antwort markieren">
                        {isRight ? '✓' : 'ABCD'[oi]}
                      </button>
                      <input className="bg-transparent w-full text-[#14284B] outline-none font-medium" placeholder={`Antwort ${'ABCD'[oi]}`} value={o}
                        onChange={e => updateItem(q._key, { options: q.options.map((x, xi) => xi === oi ? e.target.value : x) })} />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Lösung */}
          {/* Reihenfolge */}
          {q.type === 'order' && (
            <div className="space-y-3">
              <div>
                <FieldLabel>Sortier-Hinweis für die Spieler (optional)</FieldLabel>
                <input className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] outline-none focus:border-[#D4A12A]" placeholder="z.B. Vom ältesten (oben) zum jüngsten (unten)" value={q.orderHint || ''} onChange={e => updateItem(q._key, { orderHint: e.target.value })} />
              </div>
              <FieldLabel>Einträge in der RICHTIGEN Reihenfolge – die App mischt sie automatisch</FieldLabel>
              {(q.orderItems || []).map((item, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 font-black flex items-center justify-center">{i + 1}</span>
                  <input className="flex-1 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" placeholder={`Eintrag ${i + 1}`} value={item}
                    onChange={e => updateItem(q._key, { orderItems: q.orderItems.map((x, xi) => xi === i ? e.target.value : x) })} />
                  <button onClick={() => { const n = [...q.orderItems]; if (i > 0) { [n[i - 1], n[i]] = [n[i], n[i - 1]]; updateItem(q._key, { orderItems: n }); } }} disabled={i === 0} className="p-2 text-slate-400 hover:text-[#14284B] disabled:opacity-25"><ArrowUp size={16}/></button>
                  <button onClick={() => { const n = [...q.orderItems]; if (i < n.length - 1) { [n[i + 1], n[i]] = [n[i], n[i + 1]]; updateItem(q._key, { orderItems: n }); } }} disabled={i === q.orderItems.length - 1} className="p-2 text-slate-400 hover:text-[#14284B] disabled:opacity-25"><ArrowDown size={16}/></button>
                  <button onClick={() => updateItem(q._key, { orderItems: q.orderItems.filter((_, xi) => xi !== i) })} disabled={q.orderItems.length <= 3} className="p-2 text-slate-300 hover:text-red-500 disabled:opacity-25"><Trash2 size={16}/></button>
                </div>
              ))}
              {(q.orderItems || []).length < 8 && (
                <button onClick={() => updateItem(q._key, { orderItems: [...(q.orderItems || []), ''] })} className="text-sm text-[#14284B] font-bold hover:text-[#0E1D38] flex items-center gap-1"><Plus size={16}/> Eintrag hinzufügen</button>
              )}
              <div>
                <FieldLabel>Wertung</FieldLabel>
                <select className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] font-medium" value={q.orderScoring || 'all'} onChange={e => updateItem(q._key, { orderScoring: e.target.value })}>
                  <option value="all">1 Punkt – nur für die komplett richtige Reihenfolge</option>
                  <option value="each">1 Punkt pro richtig platziertem Eintrag</option>
                  <option value="half">½ Punkt pro richtig platziertem Eintrag</option>
                </select>
              </div>
            </div>
          )}

          {/* Bild-Zoom */}
          {q.type === 'zoom' && (
            <div className="space-y-4">
              {!q.imgUrl && <p className="text-sm text-slate-500 bg-[#F8EFDF] rounded-xl p-4">🔍 Füge oben ein Bild ein (Strg+V, hineinziehen oder hochladen). Danach wählst du hier, wohin gezoomt wird.</p>}
              <ZoomFocusPicker q={q} onChange={patch => updateItem(q._key, patch)} />
              <div>
                <FieldLabel>Ablauf</FieldLabel>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[['stop', '✋ Stopp-Modus', 'Der Zoom läuft auf den Handys. Wer es erkennt, drückt Stopp und hat dann Zeit für die Antwort – je früher, desto mehr Punkte. Auf dem Beamer zoomt das Bild erst bei der Auflösung heraus.'], ['classic', '📺 Klassisch', 'Der Zoom läuft auf dem Beamer im Takt des Timers, die Teams tippen die Antwort, du bewertest.']].map(([m, l, h]) => (
                    <button key={m} onClick={() => updateItem(q._key, m === 'stop' ? { zoomMode: 'stop', timer: 0 } : { zoomMode: 'classic', timer: q.timer > 0 ? q.timer : 30 })} className={`text-left p-3 rounded-xl border-2 ${getZoomMode(q) === m ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-white'}`}>
                      <div className="font-bold text-[#14284B]">{l}</div><div className="text-xs text-slate-500">{h}</div>
                    </button>
                  ))}
                </div>
              </div>
              {getZoomMode(q) === 'stop' && (
                <div className="bg-amber-50/50 border border-[#E6D6B8] rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="flex items-center gap-2 font-semibold text-[#14284B]">⏱ Zoom-Dauer <input type="number" min="10" max="120" className="w-20 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={getZoomSeconds(q)} onChange={e => updateItem(q._key, { zoomSeconds: Math.min(120, Math.max(10, parseInt(e.target.value) || 30)) })} /> s</label>
                    <label className="flex items-center gap-2 font-semibold text-[#14284B]">✍️ Antwortzeit nach Stopp <input type="number" min="5" max="60" className="w-20 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={getZoomAnswerSeconds(q)} onChange={e => updateItem(q._key, { zoomAnswerSeconds: Math.min(60, Math.max(5, parseInt(e.target.value) || 10)) })} /> s</label>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-500 mb-1">🏆 Punkte bei richtiger Antwort – je nachdem, wann gestoppt wurde</div>
                    {getZoomTiers(q).map((t, ti, all) => (
                      <div key={ti} className="flex items-center gap-2 text-sm mb-1.5">
                        <span className="text-slate-500 w-20">Stopp bis</span>
                        <input type="number" min="0" step="0.5" className="w-20 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={t.sec} onChange={e => updateItem(q._key, { zoomTiers: all.map((x, xi) => xi === ti ? { ...x, sec: Math.max(0, parseFloat(String(e.target.value).replace(',', '.')) || 0) } : x) })} />
                        <span className="text-slate-500">s →</span>
                        <input type="number" min="0" max="20" step="0.5" className="w-16 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={t.points} onChange={e => updateItem(q._key, { zoomTiers: all.map((x, xi) => xi === ti ? { ...x, points: Math.max(0, parseFloat(String(e.target.value).replace(',', '.')) || 0) } : x) })} />
                        <span className="text-slate-500">Punkte</span>
                        {all.length > 1 && <button onClick={() => updateItem(q._key, { zoomTiers: all.filter((_, xi) => xi !== ti) })} className="text-slate-300 hover:text-red-500 px-1">✕</button>}
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center gap-3 text-sm mt-2">
                      {getZoomTiers(q).length < 6 && <button onClick={() => { const all = getZoomTiers(q); const last = all[all.length - 1]; updateItem(q._key, { zoomTiers: [...all, { sec: Math.min(getZoomSeconds(q), (last?.sec || 5) + 5), points: Math.max(0.5, (last?.points || 1) - 0.5) }] }); }} className="text-xs font-bold text-[#14284B]">＋ Stufe</button>}
                      <label className="flex items-center gap-2 text-slate-500">danach <input type="number" min="0" max="20" step="0.5" className="w-16 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={q.zoomLatePoints || 0} onChange={e => updateItem(q._key, { zoomLatePoints: Math.max(0, parseFloat(String(e.target.value).replace(',', '.')) || 0) })} /> Punkte</label>
                    </div>
                    <p className="text-xs text-slate-500 mt-2">Die App wertet automatisch (Tippfehler werden toleriert, alternative Lösungen mit „|“ trennen). Bei der Auflösung kannst du jede Antwort noch per ✓/✗ korrigieren.</p>
                  </div>
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <FieldLabel>Start-Zoom</FieldLabel>
                  <select className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] font-medium" value={q.zoomStart || 6} onChange={e => updateItem(q._key, { zoomStart: Number(e.target.value) })}>
                    <option value={3}>3× – leicht</option>
                    <option value={6}>6× – mittel</option>
                    <option value={10}>10× – schwer</option>
                    <option value={16}>16× – sehr schwer</option>
                  </select>
                </div>
                <div className={`text-xs text-slate-500 bg-slate-50 rounded-xl p-3 self-end ${getZoomMode(q) === 'stop' ? 'hidden' : ''}`}>
                  ⏱ Der Zoom läuft im Takt des Timers ({q.timer > 0 ? `${q.timer}s` : `${ZOOM_DEFAULT_SECONDS}s ohne Timer`}) – einstellbar unter „Mehr Optionen“. Das ganze Bild erscheint bei der Auflösung. Antworten wie bei Freitext, du bewertest.
                </div>
              </div>
            </div>
          )}

          {['text', 'estimation', 'buzzer', 'step', 'zoom'].includes(q.type) && (
            <div>
              <FieldLabel>{q.type === 'estimation' ? 'Richtige Zahl' : 'Lösung (nur für dich)'}</FieldLabel>
              <input type={q.type === 'estimation' ? 'number' : 'text'} className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] outline-none focus:border-[#D4A12A]"
                value={q.correctValue} onChange={e => updateItem(q._key, { correctValue: e.target.value })}
                placeholder={q.type === 'estimation' ? 'Leer lassen, wenn du das Ergebnis erst live einträgst (z.B. nach dem Wiegen)' : 'z.B. Goethe'} />
            </div>
          )}

          {/* Stufen-Rätsel */}
          {q.type === 'step' && (
            <div>
              <FieldLabel>Hinweise & Punkte</FieldLabel>
              <div className="space-y-2">
                {(q.steps || []).map((step, sIdx) => (
                  <div key={sIdx} className="flex gap-2 items-center">
                    <span className="font-black text-[#B9A274] w-6 text-right">{sIdx + 1}.</span>
                    <input placeholder={`Hinweis ${sIdx + 1} …`} className="flex-1 p-3 rounded-xl bg-slate-50 border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" value={step.text} onChange={e => updateStep(q._key, sIdx, { text: e.target.value })} />
                    <div className="flex items-center gap-1 bg-amber-50 border border-amber-100 rounded-xl px-2">
                      <input type="number" className="w-12 py-3 bg-transparent text-center font-bold text-[#D4A12A] outline-none" value={step.points} onChange={e => updateStep(q._key, sIdx, { points: Number(e.target.value) })} title="Punkte für diesen Hinweis" />
                      <span className="text-xs text-amber-500 font-bold pr-1">Pkt</span>
                    </div>
                    <button onClick={() => updateItem(q._key, { steps: q.steps.filter((_, i) => i !== sIdx) })} className="text-slate-300 p-2 hover:text-red-500 rounded-xl"><Trash2 size={18}/></button>
                  </div>
                ))}
              </div>
              <button onClick={() => updateItem(q._key, { steps: [...(q.steps || []), { text: '', points: 1 }] })} className="text-sm text-[#14284B] font-bold hover:text-[#0E1D38] flex items-center gap-1 mt-3">
                <Plus size={16}/> Weiteren Hinweis hinzufügen
              </button>
            </div>
          )}

          {/* Geo */}
          {q.type === 'geo' && (
            <div className="space-y-4">
              <div>
                <FieldLabel>📍 Ziel auf der Karte anklicken</FieldLabel>
                <div className="w-full rounded-2xl overflow-hidden border border-[#DCC7A0] z-0 relative" style={{ height: '320px' }}>
                  <MapErrorBoundary>
                    <GeoMap key={`admin-${q._key}`} lat={q.targetLat ?? DEFAULT_GEO.lat} lng={q.targetLng ?? DEFAULT_GEO.lng} isTarget={true} hideLabels={false}
                      onMapClick={(p) => updateItem(q._key, { targetLat: p.lat, targetLng: p.lng })} />
                  </MapErrorBoundary>
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <FieldLabel>Kartenstil</FieldLabel>
                  <select className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] font-medium" value={q.mapStyle || 'comic'} onChange={e => updateItem(q._key, { mapStyle: e.target.value })}>
                    {Object.entries(MAP_STYLES).map(([k, st]) => <option key={k} value={k}>{st.label}</option>)}
                  </select>
                </div>
                <div>
                  <FieldLabel>Startausschnitt auf den Handys</FieldLabel>
                  <select className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] font-medium" value={q.startView || 'europe'} onChange={e => updateItem(q._key, { startView: e.target.value })}>
                    {Object.entries(MAP_VIEWS).map(([k, vw]) => <option key={k} value={k}>{vw.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="bg-amber-50/50 border border-[#E6D6B8] rounded-2xl p-4 space-y-3">
                <FieldLabel>🏆 Punkte</FieldLabel>
                <div className="grid sm:grid-cols-2 gap-2">
                  {GEO_MODES.map(m => (
                    <button key={m.value} onClick={() => updateItem(q._key, { geoScoring: m.value })} className={`text-left p-3 rounded-xl border-2 ${getGeoMode(q) === m.value ? 'border-[#D4A12A] bg-white' : 'border-[#E6D6B8] bg-white/60'}`}>
                      <div className="font-bold text-sm text-[#14284B]">{m.label}</div><div className="text-xs text-slate-500">{m.hint}</div>
                    </button>
                  ))}
                </div>
                {(getGeoMode(q) === 'ranked' || getGeoMode(q) === 'auto') && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-[#14284B]">Punkte für Platz</span>
                    {getGeoRankPoints(q).map((pt, pi) => (
                      <label key={pi} className="flex items-center gap-1 bg-white rounded-lg border border-[#E6D6B8] px-2 py-1">
                        <span className="text-xs text-slate-400">{pi + 1}.</span>
                        <input type="number" min="0" max="20" className="w-12 text-center font-bold outline-none" value={pt} onChange={e => updateItem(q._key, { geoRankPoints: getGeoRankPoints(q).map((x, xi) => xi === pi ? Math.max(0, parseInt(e.target.value) || 0) : x) })} />
                      </label>
                    ))}
                    {getGeoMode(q) === 'ranked' && getGeoRankPoints(q).length < 6 && <button onClick={() => updateItem(q._key, { geoRankPoints: [...getGeoRankPoints(q), 1] })} className="text-xs font-bold text-[#14284B] px-2">＋ Platz</button>}
                    {getGeoMode(q) === 'ranked' && getGeoRankPoints(q).length > 1 && <button onClick={() => updateItem(q._key, { geoRankPoints: getGeoRankPoints(q).slice(0, -1) })} className="text-xs font-bold text-slate-400 px-2">− Platz</button>}
                  </div>
                )}
                {getGeoMode(q) === 'nearest' && (
                  <label className="flex items-center gap-2 text-sm font-semibold text-[#14284B]">Punkte für den nächsten Tipp
                    <input type="number" min="1" max="20" className="w-16 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={getGeoTopPoints(q)} onChange={e => updateItem(q._key, { geoTopPoints: Math.max(1, parseInt(e.target.value) || 1) })} />
                  </label>
                )}
                {getGeoMode(q) === 'distance' && (
                  <div className="space-y-2">
                    {getGeoTiers(q).map((t, ti, all) => (
                      <div key={ti} className="flex items-center gap-2 text-sm">
                        <span className="text-slate-500 w-10">bis</span>
                        <input type="number" min="0" className="w-24 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={t.km} onChange={e => updateItem(q._key, { geoTiers: all.map((x, xi) => xi === ti ? { ...x, km: Math.max(0, parseFloat(e.target.value) || 0) } : x) })} />
                        <span className="text-slate-500">km →</span>
                        <input type="number" min="0" max="20" className="w-16 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={t.points} onChange={e => updateItem(q._key, { geoTiers: all.map((x, xi) => xi === ti ? { ...x, points: Math.max(0, parseInt(e.target.value) || 0) } : x) })} />
                        <span className="text-slate-500">Punkte</span>
                        {all.length > 1 && <button onClick={() => updateItem(q._key, { geoTiers: all.filter((_, xi) => xi !== ti) })} className="text-slate-300 hover:text-red-500 px-1">✕</button>}
                      </div>
                    ))}
                    {getGeoTiers(q).length < 6 && <button onClick={() => { const all = getGeoTiers(q); const last = all[all.length - 1]; updateItem(q._key, { geoTiers: [...all, { km: (last?.km || 100) * 2, points: Math.max(0, (last?.points || 1) - 1) }] }); }} className="text-xs font-bold text-[#14284B]">＋ Stufe</button>}
                    <p className="text-xs text-slate-500">Weiter weg als die letzte Stufe = 0 Punkte. Die Stufen werden automatisch nach km sortiert.</p>
                  </div>
                )}
                {getGeoMode(q) === 'bet' && (
                  <div className="space-y-2">
                    {getGeoBetTiers(q).map((t, ti, all) => (
                      <div key={ti} className="flex items-center gap-2 text-sm">
                        <span className="text-slate-500 w-14">Kreis</span>
                        <input type="number" min="1" className="w-24 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={t.km} onChange={e => updateItem(q._key, { geoBetTiers: all.map((x, xi) => xi === ti ? { ...x, km: Math.max(1, parseFloat(e.target.value) || 1) } : x) })} />
                        <span className="text-slate-500">km Radius →</span>
                        <input type="number" min="0" max="20" className="w-16 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center font-bold" value={t.points} onChange={e => updateItem(q._key, { geoBetTiers: all.map((x, xi) => xi === ti ? { ...x, points: Math.max(0, parseInt(e.target.value) || 0) } : x) })} />
                        <span className="text-slate-500">Punkte</span>
                        {all.length > 2 && <button onClick={() => updateItem(q._key, { geoBetTiers: all.filter((_, xi) => xi !== ti) })} className="text-slate-300 hover:text-red-500 px-1">✕</button>}
                      </div>
                    ))}
                    {getGeoBetTiers(q).length < 4 && <button onClick={() => { const all = getGeoBetTiers(q); const last = all[all.length - 1]; updateItem(q._key, { geoBetTiers: [...all, { km: (last?.km || 100) + 100, points: Math.max(0, (last?.points || 1) - 1) }] }); }} className="text-xs font-bold text-[#14284B]">＋ Stufe</button>}
                    <p className="text-xs text-slate-500">Die Teams wählen auf dem Handy eine Stufe – der Kreis erscheint um ihren Pin. Ziel im Kreis = Punkte der Stufe, sonst 0. Tipp: Bei großen Ländern oder Kontinent-Fragen lieber großzügige Kreise wählen.</p>
                  </div>
                )}
              </div>
              <div>
                <FieldLabel>👀 Vorschau: So sehen es die Spieler</FieldLabel>
                <div className="w-full max-w-md rounded-2xl overflow-hidden border border-[#DCC7A0] z-0 relative" style={{ height: '260px' }}>
                  <MapErrorBoundary>
                    <GeoMap key={`preview-${q._key}-${q.mapStyle || 'comic'}-${q.startView || 'europe'}`} hideLabels={true} isTarget={false} mapStyle={q.mapStyle || 'comic'} startView={q.startView || 'europe'} />
                  </MapErrorBoundary>
                </div>
              </div>
            </div>
          )}

          {/* Fun Fact */}
          {isQuestion && (
            <div>
              <FieldLabel>💡 Fun Fact zur Auflösung (optional)</FieldLabel>
              <textarea placeholder="Wird nach dem Auflösen auf dem Beamer gezeigt …" className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-[#14284B] text-sm resize-none h-20 outline-none focus:border-[#D4A12A]" value={q.note || ''} onChange={e => updateItem(q._key, { note: e.target.value })} />
              <div className="mt-2">
                <div className="text-xs font-bold text-slate-400 mb-1">🖼️ Bild zum Fun Fact (optional)</div>
                <ImageInput value={q.noteImg || ''} onChange={v => updateItem(q._key, { noteImg: v })} />
              </div>
            </div>
          )}

          {/* Mehr Optionen */}
          {isQuestion && (
            <div className="border border-[#E6D6B8] rounded-2xl">
              <button onClick={() => setShowMore(!showMore)} className="w-full flex flex-wrap items-center gap-2 px-4 py-3 text-left">
                <span className="font-bold text-slate-600">⚙️ Mehr Optionen</span>
                {moreBadges.map(b => <span key={b} className="text-xs bg-[#F8EFDF] text-[#14284B] px-2 py-1 rounded-lg font-semibold">{b}</span>)}
                <span className="ml-auto text-slate-400 text-sm">{showMore ? '▲' : '▼'}</span>
              </button>
              {showMore && (
                <div className="px-4 pb-4 space-y-2 border-t border-[#EFE3CC] pt-3">
                  {q.type !== 'buzzer' && (
                    <div className="flex items-center gap-3 py-1">
                      <Clock size={18} className="text-[#D4A12A]"/>
                      <span className="text-sm font-semibold text-[#14284B]">Timer</span>
                      <input type="number" min="0" className="w-20 bg-slate-50 p-2 rounded-lg border border-[#E6D6B8] text-center" value={q.timer} onChange={e => updateItem(q._key, { timer: parseInt(e.target.value) || 0 })} />
                      <span className="text-xs text-slate-400">Sekunden (0 = ohne Zeitlimit)</span>
                    </div>
                  )}
                  {!usesRoundJokers(qs) && allowJokers && <Toggle checked={q.isJoker} onChange={v => updateItem(q._key, { isJoker: v })} label="🌟 Joker bei dieser Frage erlauben" hint="Teams können hier ihre Punkte verdoppeln" />}
                  {q.imgUrl && <Toggle checked={q.showImg} onChange={v => updateItem(q._key, { showImg: v })} label="📱 Bild / Medien auch auf den Handys zeigen" />}
                  {q.type === 'multiple' && <Toggle checked={q.showOptionsOnBeamer !== false} onChange={v => updateItem(q._key, { showOptionsOnBeamer: v })} label="📺 Antwortmöglichkeiten A–D auf dem Beamer zeigen" hint="Bei der Auflösung wird die richtige grün, mit Anzahl der Tipps" />}
                  {supportsShowAnswers && <Toggle checked={q.showAnswers !== false} onChange={v => updateItem(q._key, { showAnswers: v })} label="📺 Antworten der Spieler auf dem Beamer zeigen" />}
                </div>
              )}
            </div>
          )}

          {/* Rundenabschluss am Ende dieser Runde */}
          {q.type === 'round' && (() => {
            let end = qs.findIndex((x, j) => j > selectedIndex && x.type === 'round'); if (end === -1) end = qs.length;
            const endItem = qs.slice(selectedIndex + 1, end).find(x => x.type === 'roundEnd');
            return (
              <div className={`rounded-xl px-4 py-3 border ${endItem ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-[#EFE3CC]'}`}>
                <Toggle checked={!!endItem} onChange={v => v ? addRoundEnds([q._key]) : setQs(prev => prev.filter(x => x._key !== endItem._key))}
                  label="🏁 Abschlussfolie am Ende der Runde" hint={endItem ? '„Das war …“ mit Highlights – steht hinter der letzten Frage dieser Runde.' : 'Fügt hinter der letzten Frage eine Folie „Das war …“ mit Highlights und Rundenwertung ein.'} />
                {qs.filter(x => x.type === 'round').length > 1 && (
                  <button onClick={() => addRoundEnds(qs.filter(x => x.type === 'round').map(x => x._key))} className="mt-2 text-xs font-bold text-slate-500 hover:text-[#14284B] underline">für alle Runden einfügen</button>
                )}
              </div>
            );
          })()}

          {/* Joker-Runde */}
          {q.type === 'round' && (
            <div className={`rounded-xl px-4 py-3 border ${q.jokerRound ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-[#EFE3CC]'}`}>
              <Toggle checked={!!q.jokerRound} onChange={v => updateItem(q._key, { jokerRound: v })} label="🌟 Joker-Runde" hint={q.jokerRound ? 'Jedes Team darf in dieser Runde bei einer Frage seiner Wahl einen Joker setzen – die Punkte zählen doppelt. Games zählen nicht.' : 'Jokerfreie Runde – die Teams sehen keinen Joker-Hinweis.'} />
            </div>
          )}

          {/* Hintergrund auf dem Beamer (Fragen & Games) */}
          {!['slide', 'round', 'break'].includes(q.type) && (
            <div className="flex flex-wrap items-center gap-2 text-sm bg-slate-50 rounded-xl px-4 py-3 border border-[#EFE3CC]">
              <span className="font-semibold text-[#14284B] mr-1">🎨 Hintergrund auf dem Beamer</span>
              {Object.entries(SLIDE_THEMES).map(([k, th]) => (
                <button key={k} onClick={() => updateItem(q._key, { slideBg: k })} className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border-2 font-bold bg-white ${getItemTheme(q) === k ? 'border-[#D4A12A]' : 'border-transparent'}`}>
                  <span className="w-4 h-4 rounded-full border border-slate-200" style={{ background: th.bg }} />{th.label}
                </button>
              ))}
              <button onClick={() => { const theme = getItemTheme(q); const isGame = isGameItem(q); setQs(prev => prev.map(x => (!['slide', 'round', 'break'].includes(x.type) && isGameItem(x) === isGame) ? { ...x, slideBg: theme } : x)); showToast(`🎨 ${SLIDE_THEMES[getItemTheme(q)].label} für alle ${isGameItem(q) ? 'Games' : 'Fragen'} übernommen`); }}
                className="ml-auto text-xs font-bold text-slate-500 hover:text-[#14284B] underline">für alle {isGameItem(q) ? 'Games' : 'Fragen'} übernehmen</button>
            </div>
          )}

          {/* Ab hier testen */}
          {selectedIndex > 0 && (
            <button onClick={() => startFrom(selectedIndex)} className="w-full flex items-center justify-center gap-2 text-sm font-bold text-[#14284B] bg-white border-2 border-dashed border-[#DCC7A0] hover:border-[#D4A12A] rounded-xl px-4 py-2.5">▶︎ Ab hier testen <span className="font-normal text-slate-400">– startet einen Testraum mit dieser Folie</span></button>
          )}

          {/* Dauer */}
          <div className="flex flex-wrap items-center gap-3 text-sm bg-slate-50 rounded-xl px-4 py-3 border border-[#EFE3CC]">
            <span className="font-semibold text-[#14284B]">⏱️ Dauer</span>
            <span className="text-slate-500">geschätzt {fmtItem(estimateItemSeconds({ ...q, estMinutes: 0 }, timingFull))}</span>
            {lastItems[q._key] && <span className="text-emerald-700 font-semibold">· zuletzt {fmtItem(lastItems[q._key])}</span>}
            <span className="text-slate-300">·</span>
            <label className="flex items-center gap-2 text-slate-500">eigene Dauer
              <input type="number" min="0" step="0.5" className="w-20 bg-white p-1.5 rounded-lg border border-[#E6D6B8] text-center" placeholder="–" value={q.estMinutes || ''} onChange={e => updateItem(q._key, { estMinutes: Math.max(0, parseFloat(String(e.target.value).replace(',', '.')) || 0) })} /> min
            </label>
          </div>

          {/* Moderationsnotiz */}
          <div>
            <FieldLabel>🎤 Moderationsnotiz (nur für dich in der Moderatoren-Ansicht)</FieldLabel>
            <textarea placeholder="z.B. Überleitung, Anekdote, Hinweis an dich selbst …" className="w-full bg-slate-800/5 p-3 rounded-xl border border-slate-200 text-[#14284B] text-sm resize-none h-16 outline-none focus:border-slate-500" value={q.hostNotes || ''} onChange={e => updateItem(q._key, { hostNotes: e.target.value })} />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Kopfzeile */}
      <div className="bg-[#FFFBF3] p-4 md:p-5 rounded-3xl border border-[#E6D6B8] shadow-sm flex flex-wrap items-center gap-4">
        <button onClick={goBack} className="p-2 text-slate-400 hover:text-[#14284B] hover:bg-slate-50 rounded-xl" title="Zurück"><ChevronLeft size={24}/></button>
        <div className="flex-1 min-w-[220px]">
          <input placeholder="Wie heißt dein Quiz?" className="bg-transparent text-2xl font-bold outline-none w-full text-[#14284B] placeholder:text-slate-300" value={title} onChange={e => setTitle(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs">
            <span className="flex items-center gap-1 text-slate-400">
              <FolderOpen size={14}/>
              <input placeholder="Ordner (optional)" className="bg-transparent outline-none text-slate-500 w-36" value={folder} onChange={e => setFolder(e.target.value)} />
            </span>
            <span className={`font-semibold ${saveLabel.cls}`}>{saveLabel.text}</span>
          </div>
        </div>
        {(() => { const est = estimateQuiz(qs, timingFull); const st = timingStatus(est.total, timing.targetMinutes); return (
          <button onClick={() => setShowTiming(true)} className={`px-4 py-2 rounded-xl border font-bold flex flex-col items-start leading-tight ${st.text ? st.cls : 'border-[#E6D6B8] text-slate-600 hover:bg-slate-50'}`} title="Geschätzte Dauer – klicken für Details">
            <span>⏱️ ca. {fmtDuration(est.total)}</span>
            {st.text && <span className="text-[11px] font-semibold opacity-80">{timing.targetMinutes ? `Ziel ${fmtDuration(timing.targetMinutes * 60, true)} · ` : ''}{st.text}</span>}
          </button>
        ); })()}
        <button onClick={() => setShowQuizAI(true)} className="px-4 py-3 rounded-xl border-2 border-[#D4A12A] text-[#14284B] font-bold hover:bg-amber-50 flex items-center gap-2" title="Ganzes Quiz per Bauplan und KI erstellen">✨ <span className="hidden sm:inline">KI-Quiz</span></button>
        <button onClick={() => setShowSettings(true)} className="px-4 py-3 rounded-xl border border-[#E6D6B8] text-slate-600 font-bold hover:bg-slate-50 flex items-center gap-2">⚙️ <span className="hidden sm:inline">Quiz-Einstellungen</span></button>
        <button onClick={startQuiz} className="bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-3 rounded-xl font-bold shadow-md flex items-center gap-2"><Play size={18}/> Quiz starten</button>
      </div>

      {qs.length <= 1 && !(qs[0]?.q || '').trim() && (
        <button onClick={() => setShowQuizAI(true)} className="w-full mb-6 text-left rounded-3xl p-6 bg-[#14284B] text-[#F4E9D4] shadow-xl hover:shadow-2xl transition-shadow flex items-center gap-5">
          <span className="text-5xl">✨</span>
          <span className="flex-1">
            <span className="block text-2xl font-bold text-[#D4A12A]">Quiz mit KI erstellen</span>
            <span className="block opacity-80">Runden, Fragetypen, Spiele und Folien auswählen – Prompt kopieren – Antwort einfügen – fertig ist der Entwurf. Gern auch aus einer gespeicherten Vorlage.</span>
          </span>
          <span className="text-3xl">→</span>
        </button>
      )}

      <div className="grid lg:grid-cols-[340px_1fr] gap-6 items-start">
        {/* Ablaufliste */}
        <div className="bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-sm lg:sticky lg:top-24">
          <div className="px-5 py-4 border-b border-[#EFE3CC] flex justify-between items-baseline">
            <h3 className="font-bold text-[#14284B]">Ablauf</h3>
            <span className="text-xs text-slate-400">{qs.filter(q => q.type === 'round').length > 0 && `${qs.filter(q => q.type === 'round').length} Runden · `}{questionCount} Fragen · {slideCount} Folien</span>
          </div>
          <div className="p-2 max-h-[60vh] overflow-y-auto" onDragOver={e => e.preventDefault()} onDrop={onDropList}>
            {qs.length === 0 && <p className="text-sm text-slate-400 text-center py-8">Noch leer – füge unten etwas hinzu.</p>}
            {(() => {
              // Runden-Zugehörigkeit vorab berechnen
              let current = null;
              const roundOf = qs.map(q => { if (q.type === 'round') current = q._key; return current; });
              const questionsInRound = {};
              qs.forEach((q, i) => { const r = roundOf[i]; if (r && q.type !== 'round' && !isInfoItem(q)) questionsInRound[r] = (questionsInRound[r] || 0) + 1; });
              return qs.map((q, i) => {
              const info = getTypeInfo(q.type);
              const isSel = q._key === selected?._key;
              const warn = getWarnings(q).length > 0;
              const inRound = roundOf[i] && q.type !== 'round';
              if (inRound && collapsed[roundOf[i]]) return null;
              if (q.type === 'round') {
                const isCollapsed = !!collapsed[q._key];
                return (
                  <div key={q._key}>
                    {dropIndex === i && dragKey && <div className="h-1 bg-[#D4A12A] rounded-full mx-2 my-1" />}
                    <div draggable
                      onDragStart={e => { setDragKey(q._key); e.dataTransfer.effectAllowed = 'move'; }}
                      onDragEnd={() => { setDragKey(null); setDropIndex(null); }}
                      onDragOver={e => onDragOverItem(e, i)}
                      onClick={() => setSelectedKey(q._key)}
                      className={`group flex items-center gap-2 px-3 py-3 mt-2 rounded-xl cursor-pointer transition-colors bg-indigo-50 ${isSel ? 'ring-2 ring-[#D4A12A]' : 'hover:bg-indigo-100'} ${dragKey === q._key ? 'opacity-40' : ''}`}>
                      <button onClick={e => { e.stopPropagation(); setCollapsed(c => ({ ...c, [q._key]: !c[q._key] })); }} className="w-6 text-indigo-400 hover:text-indigo-700 font-bold" title={isCollapsed ? 'Aufklappen' : 'Zuklappen'}>{isCollapsed ? '▶' : '▼'}</button>
                      <span className="text-lg">🎬</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-black tracking-widest text-indigo-400">RUNDE {getRoundNumber(qs, i)}</div>
                        <div className="text-sm font-bold text-indigo-900 truncate">{getItemTitle(q)}</div>
                      </div>
                      <span className="text-[11px] text-indigo-400 font-semibold">{questionsInRound[q._key] || 0} Fragen</span>
                      {warn && <span className="text-amber-500 text-sm" title={getWarnings(q).join('\n')}>⚠️</span>}
                      <button onClick={e => { e.stopPropagation(); deleteItem(q._key); }} className="opacity-0 group-hover:opacity-100 text-indigo-300 hover:text-red-500 p-1" title="Runden-Startfolie löschen (Fragen bleiben)"><Trash2 size={14}/></button>
                    </div>
                  </div>
                );
              }
              return (
                <div key={q._key} className={inRound ? 'ml-4 border-l-2 border-indigo-100 pl-1' : ''}>
                  {dropIndex === i && dragKey && <div className="h-1 bg-[#D4A12A] rounded-full mx-2 my-1" />}
                  <div draggable
                    onDragStart={e => { setDragKey(q._key); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragEnd={() => { setDragKey(null); setDropIndex(null); }}
                    onDragOver={e => onDragOverItem(e, i)}
                    onClick={() => setSelectedKey(q._key)}
                    className={`group flex items-center gap-3 px-3 py-2 rounded-xl cursor-pointer transition-colors ${isSel ? 'bg-amber-50 ring-2 ring-[#D4A12A]' : 'hover:bg-slate-50'} ${dragKey === q._key ? 'opacity-40' : ''} ${isInfoItem(q) ? 'bg-slate-50/60' : ''}`}>
                    <span className="text-slate-300 cursor-grab text-xs" title="Ziehen zum Verschieben">⋮⋮</span>
                    {q.type === 'slide' && q.imgUrl ? (
                      <QuizImage src={q.imgUrl} className="w-12 h-8 object-cover rounded-md border border-[#E6D6B8] flex-shrink-0" placeholderClassName="w-12 h-8 rounded-md bg-slate-100 flex-shrink-0" />
                    ) : (
                      <span className="w-12 h-8 flex items-center justify-center rounded-md bg-slate-100 text-lg flex-shrink-0">{info.icon}</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm truncate ${isInfoItem(q) ? 'text-slate-500 italic' : 'font-semibold text-[#14284B]'}`}>{getItemTitle(q)}</div>
                      <div className="text-[11px] text-slate-400 flex gap-2">
                        <span>{isInfoItem(q) ? info.label : `Frage ${getQuestionNumber(qs, i)} · ${info.label}`}</span>
                        <span className={Number(q.estMinutes) > 0 ? 'text-[#B98A1C] font-semibold' : ''} title={Number(q.estMinutes) > 0 ? 'Eigene Dauer' : 'Geschätzte Dauer'}>· {q.type === 'round' ? `Runde ≈ ${fmtDuration(estimateQuiz(qs, timingFull).rounds.find(r => r.from === i)?.sec || 0, true)}` : `~${fmtItem(estimateItemSeconds(q, timingFull))}`}</span>
                        {lastItems[q._key] && q.type !== 'round' && <span className="text-emerald-700" title="So lange hat es beim letzten Quizabend gedauert">· zuletzt {fmtItem(lastItems[q._key])}</span>}
                        {getJokerScope({ questions: qs, allowJokers }, i) && <span title="Joker möglich">🌟</span>}
                      </div>
                    </div>
                    {warn && <span className="text-amber-500 text-sm" title={getWarnings(q).join('\n')}>⚠️</span>}
                    <button onClick={e => { e.stopPropagation(); duplicateItem(q._key); }} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-[#14284B] p-1" title="Duplizieren"><Copy size={14}/></button>
                    <button onClick={e => { e.stopPropagation(); deleteItem(q._key); }} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 p-1" title="Löschen"><Trash2 size={14}/></button>
                  </div>
                </div>
              );
            });
            })()}
            {dropIndex === qs.length && dragKey && <div className="h-1 bg-[#D4A12A] rounded-full mx-2 my-1" />}
          </div>
          <div className="p-3 border-t border-[#EFE3CC] grid grid-cols-2 gap-2">
            <button onClick={() => setPicker({ mode: 'add' })} className="col-span-2 bg-[#D4A12A] hover:bg-[#B98A1C] text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm"><Plus size={18}/> Hinzufügen</button>
            <button onClick={() => addItem('round')} className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 py-3 rounded-xl font-bold flex items-center justify-center gap-2 text-sm">🎬 Runde</button>
            <button onClick={() => openSlideImport(false)} disabled={!!importing} className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 py-3 rounded-xl font-bold flex items-center justify-center gap-2 text-sm">
              {importing ? `${importing.done}/${importing.total} …` : <><ImageIcon size={16}/> Folien</>}
            </button>
          </div>
        </div>

        {/* Detail */}
        <div>
          {selected && showPreview && <EditorPreview qs={qs} index={selectedIndex} allowJokers={allowJokers} onClose={() => togglePreview(false)} />}
          {selected && !showPreview && (
            <button onClick={() => togglePreview(true)} className="mb-4 text-sm font-bold text-[#14284B] hover:text-[#0E1D38]">👀 Vorschau einblenden</button>
          )}
          {selected ? renderDetail(selected) : (
            <div className="bg-[#FFFBF3] rounded-3xl border-2 border-dashed border-[#DCC7A0] p-16 text-center text-slate-400">
              <div className="text-5xl mb-4">✨</div>
              <p className="mb-6">Dein Quiz ist noch leer.</p>
              <button onClick={() => setPicker({ mode: 'add' })} className="bg-[#D4A12A] text-white px-6 py-3 rounded-xl font-bold">Erstes Element hinzufügen</button>
            </div>
          )}
        </div>
      </div>

      {/* Versteckte Datei-Eingaben */}
      <input type="file" accept="image/*" multiple ref={slideImportRef} onChange={handleSlideImport} className="hidden" />
      <input type="file" accept=".csv" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />

      {picker && (
        <TypePicker title={picker.mode === 'add' ? 'Was möchtest du hinzufügen?' : 'Typ ändern'} currentType={picker.mode === 'change' ? selected?.type : null}
          onPick={picker.mode === 'add' ? addItem : changeType} onClose={() => setPicker(null)} />
      )}

      {showQuizAI && <QuizAIModal hasContent={qs.some(x => !isInfoItem(x) && (x.q || '').trim())} onClose={() => setShowQuizAI(false)} onApply={(res, mode) => {
        if (mode === 'replace' && qs.some(x => (x.q || '').trim()) && !window.confirm('Das aktuelle Quiz wird durch das KI-Quiz ersetzt. Fortfahren?')) return;
        setQs(prev => mode === 'append' ? [...prev, ...res.items] : res.items);
        if (mode === 'replace' || !title.trim()) { if (res.title && !title.trim()) setTitle(res.title); }
        setSelectedKey(res.items[0]?._key || null);
        setShowQuizAI(false);
        showToast(`✨ ${res.questionCount} Fragen in ${res.roundCount} Runden übernommen`);
      }} />}

      {swapKey && (() => {
        const i = qs.findIndex(x => x._key === swapKey);
        const item = qs[i];
        if (!item) return null;
        const r = qs.slice(0, i).map(x => x.type).lastIndexOf('round');
        let end = qs.findIndex((x, j) => j > i && x.type === 'round'); if (end === -1) end = qs.length;
        const others = qs.slice(r + 1, end).filter(x => x._key !== swapKey && !isInfoItem(x) && (x.q || '').trim()).map(x => x.q.trim()).slice(0, 15);
        return <QuestionSwapModal q={item} ctx={{ roundName: r >= 0 ? qs[r].q : '', others }} onClose={() => setSwapKey(null)} onApply={(n) => {
          setQs(prev => prev.map(x => x._key === swapKey ? { ...n, _key: x._key, timer: n.timer || x.timer, ...(n.type === x.type && x.imgUrl ? { imgUrl: x.imgUrl } : {}) } : x));
          setSwapKey(null);
          showToast('🔁 Frage ersetzt', null);
        }} />;
      })()}

      {questAI && (() => {
        const item = qs.find(x => x._key === questAI.key);
        if (!item) return null;
        if (questAI.mode === 'prompt') return <QuestPromptModal q={item} onClose={() => setQuestAI(null)} />;
        if (questAI.mode === 'revise') return <QuestReviseModal q={item} onClose={() => setQuestAI(null)} onPaste={() => setQuestAI({ mode: 'import', key: questAI.key, revise: true })} />;
        return <QuestImportModal q={item} revise={!!questAI.revise} onClose={() => setQuestAI(null)} onApply={(incoming, mode) => {
          setQs(prev => prev.map(x => {
            if (x._key !== questAI.key) return x;
            // eingefügte Bilder über die Rätsel-ID behalten
            const oldById = Object.fromEntries((x.questStages || []).flatMap(st => st.riddles || []).map(r => [r.id, r]));
            const keep = (r) => {
              const o = oldById[r.id];
              if (!o) return r;
              const out = { ...r };
              if (o.imgUrl && !r.imgUrl) out.imgUrl = o.imgUrl;
              if (o.kind && o.kind !== 'text') { out.kind = o.kind; if (o.grid) out.grid = o.grid; if (o.slideSize) out.slideSize = o.slideSize; } // Puzzles behalten ihre Art
              return out;
            };
            const data = { ...incoming, stages: incoming.stages.map(st => ({ ...st, riddles: st.riddles.map(keep) })) };
            if (mode === 'append') return { ...x, questStages: [...(x.questStages || []), ...data.stages] };
            return { ...x, questStages: data.stages, q: data.title || x.q, note: data.intro || x.note, questMinutes: data.minutes || x.questMinutes };
          }));
          showToast(questAI.revise ? "🔁 Änderungen übernommen" : `🍾 ${incoming.stages.reduce((n, st) => n + st.riddles.length, 0)} Rätsel übernommen`);
        }} />;
      })()}

      {showTiming && <TimingModal qs={qs} timing={timing} stats={learnStats} runs={runs} onChange={setTiming} onClose={() => setShowTiming(false)} />}

      {showSettings && (
        <Modal title="⚙️ Quiz-Einstellungen" onClose={() => setShowSettings(false)}>
          <div className="space-y-6">
            <div>
              <FieldLabel>📊 Rangliste rechts auf dem Beamer</FieldLabel>
              <div className="grid grid-cols-3 gap-2">
                {[['total', 'Gesamtstand', 'Immer sichtbar'], ['round', 'Nur diese Runde', 'Gesamtstand gibt es auf den Zwischenstand-Folien'], ['hidden', 'Ausgeblendet', 'Spannung bis zum Zwischenstand']].map(([m, l, h]) => (
                  <button key={m} onClick={() => setSidebarMode(m)} className={`text-left p-3 rounded-xl border-2 ${sidebarMode === m ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-white'}`}>
                    <div className="font-bold text-sm text-[#14284B]">{l}</div><div className="text-xs text-slate-500">{h}</div>
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-400 mt-1">Startwert – während des Quiz kannst du es jederzeit über der Rangliste umschalten.</p>
            </div>

            {usesRoundJokers(qs) ? (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-[#14284B]">
                🌟 <b>Joker</b> stellst du jetzt pro Runde ein – direkt bei der Runden-Folie („Joker-Runde“). Jedes Team hat dann pro Joker-Runde einen Joker.
              </div>
            ) : (
              <div>
                <Toggle checked={allowJokers} onChange={setAllowJokers} label="🌟 Joker-Modus" hint="Jedes Team darf einmal pro Quiz bei einer Joker-Frage seine Punkte verdoppeln. Tipp: Lege Runden-Folien an – dann stellst du Joker pro Runde ein." />
              </div>
            )}

            <div>
              <FieldLabel>Für alle Fragen auf einmal</FieldLabel>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => applyGlobal('showAnswers', true, '👁️ Antworten zeigen')} className="text-sm bg-slate-50 hover:bg-[#F8EFDF] text-slate-600 px-3 py-3 rounded-xl border border-slate-200">👁️ Antworten zeigen</button>
                <button onClick={() => applyGlobal('showAnswers', false, '🙈 Antworten verbergen')} className="text-sm bg-slate-50 hover:bg-[#F8EFDF] text-slate-600 px-3 py-3 rounded-xl border border-slate-200">🙈 Antworten verbergen</button>
                <button onClick={() => applyGlobal('showImg', true, '📱 Bilder aufs Handy')} className="text-sm bg-slate-50 hover:bg-[#F8EFDF] text-slate-600 px-3 py-3 rounded-xl border border-slate-200">📱 Bilder aufs Handy</button>
                <button onClick={() => applyGlobal('showImg', false, '🚫 Keine Bilder aufs Handy')} className="text-sm bg-slate-50 hover:bg-[#F8EFDF] text-slate-600 px-3 py-3 rounded-xl border border-slate-200">🚫 Keine Bilder aufs Handy</button>
              </div>
            </div>

            <div>
              <FieldLabel>🖼️ Folien aus PowerPoint</FieldLabel>
              <p className="text-xs text-slate-500 mb-3">In PowerPoint: Datei → Exportieren → PNG → „Alle Folien“. Dann hier alle Bilder auf einmal auswählen.</p>
              <button onClick={() => openSlideImport(true)} disabled={!!importing} className="w-full bg-indigo-50 hover:bg-indigo-100 text-indigo-700 py-3 rounded-xl font-bold text-sm">
                {importing ? `Folien werden gespeichert … ${importing.done}/${importing.total}` : 'Folien ans Ende anhängen'}
              </button>
            </div>

            <div>
              <FieldLabel>📄 Fragen per Excel / CSV</FieldLabel>
              <div className="flex gap-2">
                <button onClick={() => fileInputRef.current?.click()} className="flex-1 bg-[#F8EFDF] hover:bg-[#F0E3C8] text-[#14284B] py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2"><Upload size={16}/> CSV importieren</button>
                <button onClick={downloadCsvTemplate} className="flex-1 bg-[#FFFBF3] border border-[#E6D6B8] hover:bg-slate-50 text-slate-600 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2"><Download size={16}/> Vorlage</button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] bg-slate-800 text-white pl-5 pr-2 py-2 rounded-2xl shadow-2xl flex items-center gap-4 max-w-[90vw]">
          <span className="text-sm">{toast.msg}</span>
          {toast.undo && <button onClick={toast.undo} className="bg-[#FFFBF3]/10 hover:bg-[#FFFBF3]/20 px-3 py-2 rounded-xl text-sm font-bold text-[#D4A12A]">Rückgängig</button>}
          <button onClick={() => setToast(null)} className="p-2 text-slate-400 hover:text-white"><X size={16}/></button>
        </div>
      )}
    </div>
  );
}

// Aufklappbare Rätsel-Karte im Flaschenpost-Editor
function RiddleCard({ initialOpen, number, title, warn, points, children }) {
  const [open, setOpen] = useState(!!initialOpen);
  return (
    <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-xl">
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
        <span className="w-8 h-8 rounded-lg bg-[#14284B] text-[#D4A12A] font-black flex items-center justify-center text-sm">{number}</span>
        <span className="flex-1 font-bold text-[#14284B] truncate">{title}</span>
        {warn && <span className="text-amber-500 text-xs font-bold">⚠️ Lösung fehlt</span>}
        <span className="text-xs text-slate-400">{points} Pkt</span>
        <span className="text-slate-400 text-sm">{open ? '▲' : '▼'}</span>
      </button>
      {open && <div className="px-4 pb-4 space-y-3">{children}</div>}
    </div>
  );
}
