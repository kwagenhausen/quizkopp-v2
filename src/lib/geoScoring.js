// --- GEO-QUIZ: PUNKTEVERTEILUNG ---
// ranked  : feste Plätze (z.B. 3 · 2 · 1 oder eigene Werte)
// nearest : nur der nächste Tipp bekommt Punkte
// auto    : nach Teamanzahl (bis 3 Teams nur der Nächste, 4–6 die besten zwei, ab 7 die besten drei)
// distance: nach Entfernung in km-Stufen (z.B. bis 50 km = 3, bis 200 km = 2, bis 500 km = 1)

export const GEO_MODES = [
  { value: 'ranked', label: '🏅 Nach Platzierung', hint: 'Die nächsten Tipps bekommen feste Punkte – Werte frei wählbar.' },
  { value: 'auto', label: '👥 Nach Teamanzahl', hint: 'Bis 3 Teams nur der Nächste · 4–6 Teams die besten zwei · ab 7 Teams die besten drei.' },
  { value: 'nearest', label: '🎯 Nur der Nächste', hint: 'Nur der Tipp, der am dichtesten dran ist, bekommt Punkte.' },
  { value: 'distance', label: '📏 Nach Entfernung (km)', hint: 'Jeder Tipp innerhalb einer Stufe bekommt deren Punkte – auch mehrere Teams.' },
];

export const DEFAULT_GEO_TIERS = [{ km: 50, points: 3 }, { km: 200, points: 2 }, { km: 500, points: 1 }];
export const getGeoMode = (q) => q?.geoScoring || 'ranked';
export const getGeoRankPoints = (q) => (Array.isArray(q?.geoRankPoints) && q.geoRankPoints.length ? q.geoRankPoints.map(n => Math.max(0, Number(n) || 0)) : [3, 2, 1]);
export const getGeoTopPoints = (q) => Math.max(1, Number(q?.geoTopPoints) || 3);
export const getGeoTiers = (q) => (Array.isArray(q?.geoTiers) && q.geoTiers.length ? q.geoTiers : DEFAULT_GEO_TIERS)
  .map(t => ({ km: Math.max(0, Number(t.km) || 0), points: Math.max(0, Number(t.points) || 0) }))
  .sort((a, b) => a.km - b.km);

// Punkte-Tabelle für Platzierungen (Index = Platz - 1)
export const getGeoPlaceTable = (q, teamCount) => {
  const mode = getGeoMode(q);
  const base = getGeoRankPoints(q);
  if (mode === 'nearest') return [getGeoTopPoints(q)];
  if (mode === 'auto') return base.slice(0, teamCount <= 3 ? 1 : teamCount <= 6 ? 2 : 3);
  return base;
};

// Punkte für eine Entfernung, gegeben alle Entfernungen (Gleichstand = gleicher Platz)
export const getGeoPoints = (q, dist, allDists, teamCount) => {
  if (dist === null || dist === undefined || isNaN(dist)) return 0;
  if (getGeoMode(q) === 'distance') {
    const tier = getGeoTiers(q).find(t => dist <= t.km);
    return tier ? tier.points : 0;
  }
  const place = allDists.filter(x => x < dist).length;
  return getGeoPlaceTable(q, teamCount)[place] || 0;
};

export const describeGeoScoring = (q, teamCount) => {
  if (getGeoMode(q) === 'distance') return getGeoTiers(q).map(t => `≤ ${t.km} km: ${t.points}`).join(' · ');
  return getGeoPlaceTable(q, teamCount).join(' · ');
};
