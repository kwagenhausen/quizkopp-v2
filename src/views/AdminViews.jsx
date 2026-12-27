import React, { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { ChevronLeft, Edit3, Folder, FolderOpen, Play, Plus, Trash2, Copy } from 'lucide-react';
import { db } from '../firebase';
import { TEAM_STYLES, getQuestionTotal, getTeamId, getTeamStyleIndex } from '../lib/helpers';
import { Modal, TeamAvatar } from '../components/ui';
import { deleteImages, scanImages } from '../lib/images';
import { estimateQuiz, fmtDuration } from '../lib/timing';

export function LoginView({ onJoin, onAdmin, onJoinBeamer, onJoinObserver }) {
  // Raum-Code aus dem Link übernehmen (z.B. vom QR-Code: ...?raum=AB12)
  const [c, setC] = useState(() => {
    try { return (new URLSearchParams(window.location.search).get('raum') || '').toUpperCase().slice(0, 4); } catch (e) { return ''; }
  });
  const [n, setN] = useState('');
  const [t, setT] = useState(''); 
  const [existingTeams, setExistingTeams] = useState([]); // [{ name, style, index }]
  const [styleIdx, setStyleIdx] = useState(null);          // gewähltes Team-Symbol (null = automatisch)
  const [showMore, setShowMore] = useState(false);

  // Beamer-Fenster aus der Moderatoren-Ansicht: ...?raum=AB12&ansicht=beamer
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = (params.get('raum') || '').toUpperCase();
      if (params.get('ansicht') === 'beamer' && code.length === 4) {
        window.history.replaceState(null, '', window.location.pathname);
        onJoinBeamer(code);
      }
    } catch (e) {}
  }, []);

  // Teams nur für den eingegebenen Raum laden
  useEffect(() => {
    if (c.length !== 4) { setExistingTeams([]); return; }
    const unsub = onSnapshot(query(collection(db, 'players'), where('roomCode', '==', c.toUpperCase())), s => {
      const ps = s.docs.map(d => ({ id: d.id, ...d.data() }));
      const ids = [...new Set(ps.map(p => getTeamId(p)).filter(Boolean))];
      setExistingTeams(ids.map(id => ({ name: id, index: getTeamStyleIndex(id, ps), isTeam: ps.some(p => (p.team || '').trim() === id) })));
    }, () => setExistingTeams([]));
    return () => unsub();
  }, [c]);

  return (
    <div className="max-w-md mx-auto pt-10 text-center">
      <img src="/logo.png" alt="Quizkopp Logo" className="w-64 h-auto mx-auto mb-10 drop-shadow-md transition-transform hover:scale-105" />
      <div className="bg-[#FFFBF3] p-8 rounded-3xl border border-[#E6D6B8] shadow-xl space-y-4">
        <input placeholder="RAUM-CODE" className="w-full bg-slate-50 p-4 rounded-xl text-center text-2xl font-mono border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" value={c} onChange={e=>setC(e.target.value.toUpperCase())} maxLength={4}/>
        <input placeholder="DEIN NAME" className="w-full bg-slate-50 p-4 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" value={n} onChange={e=>setN(e.target.value)}/>
        
        <div className="space-y-2">
            <input placeholder="NEUES TEAM (Optional)" className="w-full bg-slate-50 p-4 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" value={t} onChange={e=>setT(e.target.value)}/>
            {c.length === 4 && existingTeams.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-2 justify-center">
                    <span className="text-xs text-slate-400 w-full mb-1">...oder bestehendem Team beitreten:</span>
                    {existingTeams.filter(team => team.isTeam).map(team => {
                        const st = TEAM_STYLES[team.index];
                        const active = t.trim() === team.name;
                        return (
                          <button key={team.name} onClick={() => setT(team.name)} className={`pl-1 pr-4 py-1 text-sm font-semibold rounded-full border-2 transition-all flex items-center gap-2 ${active ? 'shadow-md scale-105' : 'opacity-80 hover:opacity-100'}`}
                            style={{ borderColor: st.color, backgroundColor: active ? `${st.color}33` : 'white', color: '#334155' }}>
                            <TeamAvatar style={st} size="sm" /> {team.name}
                          </button>
                        );
                    })}
                </div>
            )}
        </div>
        
        {(() => {
            // Symbol wählen – nur für ein neues Team bzw. wenn man allein spielt
            const joiningExisting = existingTeams.some(team => team.isTeam && team.name === t.trim());
            if (joiningExisting) return null;
            const used = new Set(existingTeams.map(team => team.index));
            const auto = TEAM_STYLES.findIndex((_, i) => !used.has(i));
            const current = styleIdx !== null && !used.has(styleIdx) ? styleIdx : (auto === -1 ? 0 : auto); // inzwischen vergeben? → freies nehmen
            return (
              <div className="pt-2">
                <span className="text-xs text-slate-400 block mb-2">{t.trim() ? 'Wählt euer Team-Symbol:' : 'Wähle dein Symbol:'}</span>
                <div className="grid grid-cols-6 gap-2">
                  {TEAM_STYLES.map((st, i) => {
                    const taken = used.has(i);
                    const sel = current === i;
                    return (
                      <button key={i} onClick={() => !taken && setStyleIdx(i)} disabled={taken} title={taken ? 'Schon vergeben' : st.name} aria-label={taken ? `${st.name} – schon vergeben` : st.name}
                        className={`relative aspect-square rounded-2xl text-2xl flex items-center justify-center border-2 transition-all ${sel && !taken ? 'scale-110 shadow-md' : ''} ${taken ? 'cursor-not-allowed' : 'hover:scale-105'}`}
                        style={{ borderColor: sel && !taken ? st.color : 'transparent', backgroundColor: taken ? '#E5E7EB' : `${st.color}${sel ? '33' : '14'}` }}>
                        <span style={taken ? { filter: 'grayscale(1)', opacity: 0.3 } : undefined}>{st.emoji}</span>
                        {taken && <span className="absolute inset-0 flex items-center justify-center text-slate-500 text-xl font-black">✕</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
        })()}

        <button onClick={() => {
            const used = new Set(existingTeams.map(team => team.index));
            const auto = TEAM_STYLES.findIndex((_, i) => !used.has(i));
            onJoin(c, n, t, styleIdx !== null && !used.has(styleIdx) ? styleIdx : (auto === -1 ? 0 : auto));
        }} disabled={!c || !n} className="w-full bg-[#D4A12A] text-white py-4 rounded-xl font-bold text-lg hover:bg-[#B98A1C] transition-colors shadow-md disabled:opacity-50 mt-4">Jetzt beitreten</button>
      </div>
      
      <div className="flex flex-col gap-4 mt-16 text-slate-400 text-xs px-4">
          <button onClick={() => setShowMore(!showMore)} className="mx-auto font-bold hover:text-slate-600 transition-colors">Weitere Optionen {showMore ? '▲' : '▼'}</button>
          {showMore && (
            <div className="space-y-3 border-y border-[#E6D6B8] py-4">
              <button onClick={() => { if(c.length === 4) onJoinObserver(c); else alert("Bitte 4-stelligen Raum-Code oben eintragen!"); }} className="w-full text-left hover:text-[#D4A12A] transition-colors">
                <span className="font-bold block">👀 Nur mitlesen</span>
                <span>Zuschauen auf dem Handy, ohne mitzuspielen</span>
              </button>
              <button onClick={() => { if(c.length === 4) onJoinBeamer(c); else alert("Bitte 4-stelligen Raum-Code oben eintragen!"); }} className="w-full text-left hover:text-[#D4A12A] transition-colors">
                <span className="font-bold block">📺 Dieses Gerät als Beamer</span>
                <span>Nur nötig, wenn du auf einem anderen Gerät (z.B. iPad) moderierst. Am selben Laptop öffnest du den Beamer direkt aus dem Quiz.</span>
              </button>
            </div>
          )}
          <button onClick={onAdmin} className="hover:text-slate-600 transition-colors mx-auto">Admin-Zentrale</button>
      </div>
    </div>
  );
}

export function AdminLogin({ onLogin, onBack }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e?.preventDefault();
    if (!email || !pw || busy) return;
    setBusy(true); setError('');
    const err = await onLogin(email, pw);
    if (err) { setError(err); setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="max-w-sm mx-auto bg-[#FFFBF3] p-8 rounded-3xl border border-[#E6D6B8] shadow-2xl mt-10 text-center space-y-4">
      <div className="text-4xl">⚓</div>
      <h2 className="text-3xl">Kapitäns-Login</h2>
      <label className="block text-left">
        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">E-Mail</span>
        <input type="email" autoComplete="username" className="w-full bg-white p-3 rounded-xl mt-1 border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" value={email} onChange={e => setEmail(e.target.value)} autoFocus />
      </label>
      <label className="block text-left">
        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Passwort</span>
        <input type="password" autoComplete="current-password" className="w-full bg-white p-3 rounded-xl mt-1 border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" value={pw} onChange={e => setPw(e.target.value)} />
      </label>
      {error && <p className="text-[#D93A2B] font-bold text-sm">{error}</p>}
      <div className="flex gap-2 pt-2">
        <button type="button" onClick={onBack} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold text-slate-500">Zurück</button>
        <button type="submit" disabled={busy || !email || !pw} className="flex-1 bg-[#D4A12A] text-white py-3 rounded-xl font-bold shadow-md disabled:opacity-50">{busy ? 'Moment …' : 'Login'}</button>
      </div>
    </form>
  );
}

export function AdminPanel({ onNew, onLib, onLogout, email }) {
  const [showCleanup, setShowCleanup] = useState(false);
  return (
    <div className="grid md:grid-cols-2 gap-6 pt-10">
      {showCleanup && <ImageCleanup onClose={() => setShowCleanup(false)} />}
      <button onClick={onNew} className="bg-emerald-500 text-white p-10 rounded-3xl flex flex-col items-center gap-4 hover:scale-105 transition-transform shadow-lg"><Plus size={48}/><span className="text-xl font-bold">Neues Quiz</span></button>
      <button onClick={onLib} className="bg-[#D4A12A] text-white p-10 rounded-3xl flex flex-col items-center gap-4 hover:scale-105 transition-transform shadow-lg"><FolderOpen size={48}/><span className="text-xl font-bold">Bibliothek</span></button>
      <button onClick={() => setShowCleanup(true)} className="md:col-span-2 bg-[#FFFBF3] border border-[#E6D6B8] text-slate-500 hover:text-[#14284B] hover:bg-slate-50 p-4 rounded-2xl font-bold flex items-center justify-center gap-2 shadow-sm">🧹 Bilder aufräumen</button>
      <div className="md:col-span-2 text-center mt-6 text-sm text-slate-400">
        {email && <span className="block mb-1">Angemeldet als <b className="text-slate-500">{email}</b></span>}
        <button onClick={onLogout} className="underline hover:text-slate-600">Abmelden</button>
      </div>
    </div>
  );
}

export function Library({ onSelect, onEdit, onBack, db }) {
  const [t, setT] = useState([]);
  const [currentFolder, setCurrentFolder] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [overTarget, setOverTarget] = useState(null); // Ordnername, '' = ohne Ordner, '__new' = neuer Ordner
  const [moveFor, setMoveFor] = useState(null);       // Quiz, für das das "Verschieben"-Menü offen ist (Tablet/Handy)
  const [extraFolders, setExtraFolders] = useState([]); // neu angelegte, noch leere Ordner
  const [toast, setToast] = useState('');

  useEffect(() => { 
    getDocs(collection(db,'quiz_templates')).then(s => setT(s.docs.filter(d => !d.id.startsWith('_')).map(d => ({id:d.id, ...d.data()})))); 
  }, []);

  const deleteQuiz = async (id) => { 
    if(window.confirm("Bist du sicher?")) { 
      await deleteDoc(doc(db, 'quiz_templates', id)); 
      setT(t.filter(q => q.id !== id)); 
    } 
  };

  // 📄 Quiz als Kopie anlegen und direkt im Editor öffnen – das Original bleibt unverändert
  const [copying, setCopying] = useState(null);
  const copyQuiz = async (x) => {
    if (copying) return;
    setCopying(x.id);
    try {
      const { id, runs, createdAt, updatedAt, ...rest } = x;
      const base = (x.title || 'Quiz').replace(/\s*\(Kopie( \d+)?\)$/, '');
      const taken = new Set(t.map(q => q.title));
      let title = `${base} (Kopie)`; let n = 2;
      while (taken.has(title)) title = `${base} (Kopie ${n++})`;
      const ref = doc(collection(db, 'quiz_templates'));
      const copy = { ...rest, title, createdAt: Date.now() };
      await setDoc(ref, copy);
      const created = { id: ref.id, ...copy };
      setT(prev => [...prev, created]);
      onEdit(created);
    } catch (e) {
      console.error(e);
      alert('Kopieren hat nicht geklappt – bitte nochmal versuchen.');
    }
    setCopying(null);
  };

  const folders = [...new Set([...t.map(q => (q.folder || '').trim()), ...extraFolders].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2500); };

  // Quiz in einen Ordner verschieben ('' = ohne Ordner)
  const moveQuiz = async (id, folder) => {
    const quiz = t.find(q => q.id === id);
    if (!quiz || (quiz.folder || '').trim() === folder) return;
    setT(prev => prev.map(q => q.id === id ? { ...q, folder } : q));
    try {
      await updateDoc(doc(db, 'quiz_templates', id), { folder });
      showToast(folder ? `„${quiz.title}“ → ${folder}` : `„${quiz.title}“ liegt jetzt ohne Ordner`);
    } catch (e) {
      console.error(e);
      setT(prev => prev.map(q => q.id === id ? { ...q, folder: quiz.folder || '' } : q));
      alert('Verschieben hat nicht geklappt.');
    }
  };
  const askNewFolder = () => {
    const name = (window.prompt('Name des neuen Ordners:') || '').trim();
    if (!name) return null;
    setExtraFolders(f => [...new Set([...f, name])]);
    return name;
  };

  // Drag & Drop
  const dropProps = (target) => ({
    onDragOver: (e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOverTarget(target); },
    onDragLeave: () => setOverTarget(o => (o === target ? null : o)),
    onDrop: (e) => {
      e.preventDefault();
      const id = dragId || e.dataTransfer.getData('text/plain');
      setDragId(null); setOverTarget(null);
      if (!id) return;
      if (target === '__new') { const name = askNewFolder(); if (name) moveQuiz(id, name); }
      else moveQuiz(id, target);
    },
  });
  const ring = (target) => (overTarget === target ? 'ring-4 ring-[#D4A12A] scale-[1.03] bg-amber-50' : '');

  const displayQuizzes = currentFolder 
    ? t.filter(q => (q.folder || '').trim() === currentFolder) 
    : t.filter(q => !q.folder || q.folder.trim() === '');

  const statsOf = (x) => {
    const qs = x.questions || [];
    const games = qs.filter(q => ['regatta', 'quest', 'glasen', 'flags', 'hering', 'seagull'].includes(q.type)).length;
    const slides = qs.filter(q => ['slide', 'round'].includes(q.type)).length;
    return [`${getQuestionTotal(qs)} Fragen`, slides ? `${slides} Folien` : null, games ? `${games} Games` : null, qs.length ? `⏱️ ca. ${fmtDuration(estimateQuiz(qs, x.timing).total)}` : null, (x.runs || []).length ? `zuletzt ${fmtDuration(x.runs[x.runs.length - 1].total + ((x.timing && x.timing.openingMinutes) ?? 10) * 60)}` : null].filter(Boolean).join(' · ');
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center bg-[#FFFBF3] p-4 rounded-2xl border border-[#E6D6B8] shadow-sm">
        <h2 className="text-2xl font-bold flex items-center gap-3 text-[#14284B]">
          {currentFolder ? (
            <>
              <button onClick={() => setCurrentFolder(null)} {...dropProps('')} className={`p-2 hover:bg-[#F8EFDF] text-slate-400 hover:text-[#14284B] rounded-lg transition-all ${ring('')}`} title="Zurück zur Übersicht (hierher ziehen = aus dem Ordner nehmen)">
                <ChevronLeft size={24}/>
              </button> 
              <Folder size={28} className="text-[#8C7A55]"/>
              {currentFolder}
            </>
          ) : (
             <>
               <FolderOpen size={28} className="text-[#D4A12A]"/> Deine Bibliothek
             </>
          )}
        </h2>
        <div className="flex items-center gap-2">
          <button onClick={() => { const n = askNewFolder(); if (n) showToast(`Ordner „${n}“ angelegt – zieh ein Quiz hinein.`); }} className="text-sm text-[#14284B] hover:text-[#D4A12A] px-3 py-2 font-bold flex items-center gap-1"><Plus size={16}/> Neuer Ordner</button>
          <button onClick={onBack} className="text-slate-400 hover:text-slate-600 px-4 py-2 font-bold transition-colors">Schließen</button>
        </div>
      </div>

      {/* Ablage-Leiste beim Ziehen: in jeden Ordner verschieben – auch von einem Ordner in den nächsten */}
      {dragId && (
        <div className="sticky top-20 z-20 bg-[#14284B] text-[#F4E9D4] rounded-2xl p-3 shadow-xl flex flex-wrap items-center gap-2">
          <span className="text-xs font-black tracking-widest px-2">VERSCHIEBEN NACH</span>
          <span {...dropProps('')} className={`px-4 py-2 rounded-xl border-2 border-dashed border-[#F4E9D4]/40 text-sm font-bold transition-all ${overTarget === '' ? 'bg-[#D4A12A] text-[#14284B] border-[#D4A12A]' : ''}`}>📂 Ohne Ordner</span>
          {folders.map(f => (
            <span key={f} {...dropProps(f)} className={`px-4 py-2 rounded-xl border-2 border-dashed border-[#F4E9D4]/40 text-sm font-bold transition-all ${overTarget === f ? 'bg-[#D4A12A] text-[#14284B] border-[#D4A12A]' : ''}`}>📁 {f}</span>
          ))}
          <span {...dropProps('__new')} className={`px-4 py-2 rounded-xl border-2 border-dashed border-[#F4E9D4]/40 text-sm font-bold transition-all ${overTarget === '__new' ? 'bg-[#D4A12A] text-[#14284B] border-[#D4A12A]' : ''}`}>＋ Neuer Ordner</span>
        </div>
      )}

      {!currentFolder && folders.length > 0 && (
        <div className="mb-10">
          <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4 px-2">Deine Ordner <span className="normal-case tracking-normal font-medium">– Quizzes einfach hineinziehen</span></h3>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {folders.map(f => {
              const quizCount = t.filter(q => (q.folder || '').trim() === f).length;
              return (
                <button key={f} onClick={() => setCurrentFolder(f)} {...dropProps(f)} className={`bg-[#FFFBF3] p-6 rounded-2xl flex flex-col items-center gap-3 border border-[#E6D6B8] hover:border-[#C9A96A] hover:shadow-md transition-all group ${ring(f)}`}>
                  <Folder size={48} className="text-[#B9A274] group-hover:text-[#2B4470] transition-colors"/>
                  <div className="text-center w-full">
                      <span className="font-bold text-[#14284B] truncate block w-full">{f}</span>
                      <span className="text-xs text-slate-400 font-medium">{quizCount} Quiz{quizCount !== 1 ? 'zes' : ''}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div>
        {!currentFolder && folders.length > 0 && (
            <h3 {...dropProps('')} className={`text-sm font-bold text-slate-400 uppercase tracking-widest mb-4 px-2 pt-4 border-t border-[#E6D6B8] rounded-lg transition-all ${ring('')}`}>Quizzes ohne Ordner</h3>
        )}
        
        {displayQuizzes.length === 0 && currentFolder && (
             <div className="text-center py-12 text-slate-400 italic">Dieser Ordner ist leer – zieh ein Quiz hierher oder über die Leiste oben.</div>
        )}

        <div className="space-y-4">
            {displayQuizzes.map(x => (
              <div key={x.id} draggable
                onDragStart={e => { setDragId(x.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.id); }}
                onDragEnd={() => { setDragId(null); setOverTarget(null); }}
                className={`bg-[#FFFBF3] p-6 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border border-[#EFE3CC] shadow-sm hover:shadow-md transition-all cursor-grab active:cursor-grabbing ${dragId === x.id ? 'opacity-40' : ''}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-slate-300 text-sm select-none" title="Ziehen zum Verschieben">⋮⋮</span>
                  <div className="min-w-0">
                    <p className="font-bold text-xl text-[#14284B] truncate">{x.title}</p>
                    <p className="text-sm text-slate-400">{statsOf(x)} {x.allowJokers && <span className="text-amber-500 font-bold ml-2">🌟 Joker aktiv</span>}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto relative">
                  <button onClick={() => setMoveFor(moveFor === x.id ? null : x.id)} className="p-3 text-slate-400 hover:text-[#14284B] bg-slate-50 rounded-lg transition-colors" title="In Ordner verschieben"><Folder size={20}/></button>
                  {moveFor === x.id && (
                    <div className="absolute right-0 top-14 z-30 bg-[#FFFBF3] border border-[#E6D6B8] rounded-2xl shadow-2xl p-2 w-60">
                      <div className="text-[11px] font-black tracking-widest text-slate-400 px-3 py-2">VERSCHIEBEN NACH</div>
                      <button onClick={() => { setMoveFor(null); moveQuiz(x.id, ''); }} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#F8EFDF] text-sm font-bold text-[#14284B]">📂 Ohne Ordner</button>
                      {folders.map(f => (
                        <button key={f} onClick={() => { setMoveFor(null); moveQuiz(x.id, f); }} className={`w-full text-left px-3 py-2 rounded-lg hover:bg-[#F8EFDF] text-sm font-bold ${f === (x.folder || '').trim() ? 'text-[#D4A12A]' : 'text-[#14284B]'}`}>📁 {f}{f === (x.folder || '').trim() ? ' ✓' : ''}</button>
                      ))}
                      <button onClick={() => { setMoveFor(null); const n = askNewFolder(); if (n) moveQuiz(x.id, n); }} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#F8EFDF] text-sm font-bold text-[#14284B]">＋ Neuer Ordner …</button>
                    </div>
                  )}
                  <button onClick={() => onEdit(x)} className="p-3 text-slate-400 hover:text-[#D4A12A] bg-slate-50 rounded-lg transition-colors" title="Quiz bearbeiten"><Edit3 size={20}/></button>
                  <button onClick={() => copyQuiz(x)} disabled={!!copying} className="p-3 text-slate-400 hover:text-[#14284B] bg-slate-50 rounded-lg transition-colors disabled:opacity-40" title="Als Kopie bearbeiten – das Original bleibt unverändert"><Copy size={20}/></button>
                  <button onClick={() => deleteQuiz(x.id)} className="p-3 text-slate-400 hover:text-red-500 bg-slate-50 rounded-lg transition-colors" title="Quiz löschen"><Trash2 size={20}/></button>
                  <button onClick={() => onSelect(x)} className="bg-emerald-500 hover:bg-emerald-600 text-white px-8 py-3 rounded-xl font-bold ml-auto sm:ml-2 shadow-md transition-colors w-full sm:w-auto flex items-center justify-center gap-2"><Play size={20}/> Spielen</button>
                </div>
              </div>
            ))}
        </div>
      </div>

      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] bg-slate-800 text-white px-5 py-3 rounded-2xl shadow-2xl text-sm">{toast}</div>}
    </div>
  );
}

// --- BILDER AUFRÄUMEN ---
function ImageCleanup({ onClose }) {
  const [state, setState] = useState('scanning'); // scanning | result | deleting | done | error
  const [res, setRes] = useState(null);
  const [msg, setMsg] = useState('');
  const mb = (b) => `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

  const run = async (deep) => {
    setState('scanning');
    try { setRes(await scanImages(deep)); setState('result'); }
    catch (e) { console.error(e); setMsg(e.message || String(e)); setState('error'); }
  };
  useEffect(() => { run(false); }, []);

  const del = async () => {
    if (!res || res.unused.length === 0) return;
    if (!window.confirm(`${res.unused.length} ungenutzte Bilder endgültig löschen? Das lässt sich nicht rückgängig machen.`)) return;
    setState('deleting');
    try { await deleteImages(res.unused.map(([id]) => id)); setMsg(`${res.unused.length} Bilder gelöscht (${mb(res.unusedBytes)} frei).`); setState('done'); }
    catch (e) { console.error(e); setMsg(e.message || String(e)); setState('error'); }
  };

  return (
    <Modal title="🧹 Bilder aufräumen" onClose={onClose}>
      {state === 'scanning' && <p className="text-slate-500 animate-pulse py-8 text-center">Prüfe, welche Bilder noch benutzt werden …</p>}
      {state === 'deleting' && <p className="text-slate-500 animate-pulse py-8 text-center">Lösche ungenutzte Bilder …</p>}
      {state === 'error' && <p className="text-red-500 py-4">Das hat nicht geklappt: {msg}</p>}
      {state === 'done' && (
        <div className="text-center py-6 space-y-4">
          <div className="text-5xl">✨</div>
          <p className="font-bold text-[#14284B]">{msg}</p>
          <button onClick={() => run(false)} className="text-sm text-[#14284B] font-bold">Nochmal prüfen</button>
        </div>
      )}
      {state === 'result' && res && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="bg-slate-50 rounded-2xl p-4"><div className="text-3xl font-black text-[#14284B]">{res.total}</div><div className="text-xs text-slate-400 font-bold">erfasst</div></div>
            <div className="bg-emerald-50 rounded-2xl p-4"><div className="text-3xl font-black text-emerald-600">{res.used}</div><div className="text-xs text-emerald-600 font-bold">in Benutzung</div></div>
            <div className="bg-amber-50 rounded-2xl p-4"><div className="text-3xl font-black text-amber-600">{res.unused.length}</div><div className="text-xs text-amber-600 font-bold">ungenutzt · {mb(res.unusedBytes)}</div></div>
          </div>
          {res.recentUnused > 0 && <p className="text-xs text-slate-400">{res.recentUnused} ungenutzte Bilder sind jünger als 24 Stunden und bleiben zur Sicherheit erhalten.</p>}
          {res.deep && <p className="text-xs text-emerald-600">Tiefenscan erledigt – {res.added} ältere Bilder wurden neu erfasst.</p>}
          <button onClick={del} disabled={res.unused.length === 0} className="w-full bg-red-500 hover:bg-red-600 disabled:bg-slate-200 disabled:text-slate-400 text-white py-4 rounded-2xl font-bold">
            {res.unused.length === 0 ? 'Nichts zu löschen 🎉' : `${res.unused.length} ungenutzte Bilder löschen`}
          </button>
          {!res.deep && (
            <div className="border-t border-[#EFE3CC] pt-4">
              <p className="text-xs text-slate-500 mb-2">Bilder, die vor diesem Update eingefügt wurden, kennt die Übersicht noch nicht. Ein einmaliger Tiefenscan erfasst sie – dafür werden alle Bilder einmal geladen, das kann bei vielen Folien etwas dauern.</p>
              <button onClick={() => run(true)} className="text-sm bg-slate-50 hover:bg-slate-100 text-slate-600 px-4 py-2 rounded-xl font-bold border border-slate-200">🔎 Tiefenscan starten</button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
