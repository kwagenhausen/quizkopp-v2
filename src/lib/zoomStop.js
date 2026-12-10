// --- BILD-ZOOM IM STOPP-MODUS ---
// Der Zoom läuft auf jedem Handy selbst (fair, keine Latenz). Wer meint, es erkannt zu haben, drückt Stopp
// – danach gibt es keine zweite Chance. Dann bleiben X Sekunden für die Antwort.
// Punkte: je früher gestoppt, desto mehr – nach frei wählbaren Zeitstufen, nur bei richtiger Antwort.

export const getZoomMode = (q) => (q?.zoomMode === 'stop' ? 'stop' : 'classic');
export const isZoomStop = (q) => q?.type === 'zoom' && getZoomMode(q) === 'stop';
export const getZoomSeconds = (q) => Math.min(120, Math.max(10, Number(q?.zoomSeconds) || 30));
export const getZoomAnswerSeconds = (q) => Math.min(60, Math.max(5, Number(q?.zoomAnswerSeconds) || 10));

export const DEFAULT_ZOOM_TIERS = [{ sec: 5, points: 3 }, { sec: 10, points: 2 }, { sec: 20, points: 1 }];
export const getZoomTiers = (q) => (Array.isArray(q?.zoomTiers) && q.zoomTiers.length ? q.zoomTiers : DEFAULT_ZOOM_TIERS)
  .map(t => ({ sec: Math.max(0, Number(t.sec) || 0), points: Math.max(0, Number(t.points) || 0) }))
  .sort((a, b) => a.sec - b.sec);
// Punkte für eine Stopp-Zeit (ohne Joker); nach der letzten Stufe: zoomLatePoints (Standard 0)
export const getZoomPoints = (q, stopSec) => {
  if (stopSec === null || stopSec === undefined || isNaN(stopSec)) return 0;
  const tier = getZoomTiers(q).find(t => stopSec <= t.sec);
  return tier ? tier.points : Math.max(0, Number(q?.zoomLatePoints) || 0);
};
export const describeZoomTiers = (q) => getZoomTiers(q).map(t => `bis ${t.sec} s: ${t.points}`).join(' · ');
export const getStopSec = (p, idx) => {
  const v = p?.zoomStops?.[idx];
  return v === undefined || v === null ? null : Number(v);
};
export const fmtSec = (s) => (s === null || s === undefined ? '–' : `${(Math.round(s * 10) / 10).toLocaleString('de-DE')} s`);
