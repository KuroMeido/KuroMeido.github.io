// What goes into the Word report, as a list of blocks for docx.js. No DOM here.
import { SEV_COLOR, localStamp, niceDate, hhmm, minutesBetween, photoFileName } from './util.js';
import { DRAFT_MARK, obsTitle, whereText, fixFirst, countBySeverity } from './draft.js';

export function reportFields(visit) {
  return {
    SITE: visit.site || '',
    ADDRESS: visit.address || '',
    DATE: niceDate(visit.startedAt || visit.createdAt),
    PREPARED_BY: visit.preparedBy || '',
    VISIT_NAME: visit.name || ''
  };
}

// opts: { includeTitle, planImages: Set of sheet ids with a pinned plan image, photoImages: Set of obs ids }
export function reportBlocks(visit, sheets, obs, opts = {}) {
  const sheetsById = Object.fromEntries(sheets.map((s) => [s.id, s]));
  const B = [];
  const byNo = [...obs].sort((a, b) => a.no - b.no);
  const c = countBySeverity(obs);

  if (opts.includeTitle !== false) B.push({ type: 'title', text: visit.name || 'Site visit report' });
  B.push({
    type: 'table', labelCol: true, widths: [0.28, 0.72], rows: [
      ['Site', visit.site || ''],
      ['Address', visit.address || ''],
      ['Visit date', niceDate(visit.startedAt || visit.createdAt)],
      ['Visit time', `${hhmm(visit.startedAt)}${visit.finishedAt ? ' – ' + hhmm(visit.finishedAt) : ''}`],
      ['Prepared by', visit.preparedBy || ''],
      ['Observations', `${obs.length} (Safety ${c.Safety}, Critical ${c.Critical}, Major ${c.Major}, Minor ${c.Minor}, Info ${c.Info})`],
      ['Plan sheets', sheets.map((s) => s.name).join('; ')]
    ]
  });

  B.push({ type: 'h1', text: 'Summary' });
  if (!visit.summaryEdited) B.push({ type: 'note', text: DRAFT_MARK });
  for (const para of String(visit.summary || '').split(/\n{2,}/)) if (para.trim()) B.push({ type: 'p', text: para.trim() });

  const first = fixFirst(obs);
  B.push({ type: 'h1', text: 'Fix first' });
  if (first.length) {
    B.push({
      type: 'table', header: true, widths: [0.08, 0.14, 0.4, 0.38],
      rows: [['#', 'Severity', 'Item', 'Where'], ...first.map((o) => [
        String(o.no),
        { text: o.severity, color: SEV_COLOR[o.severity].fg.slice(1), bold: true },
        obsTitle(o),
        whereText(o, sheetsById)
      ])]
    });
  } else {
    B.push({ type: 'p', text: 'No Safety, Critical or Major items.' });
  }

  const pinnedSheets = sheets.filter((s) => opts.planImages && opts.planImages.has(s.id));
  if (pinnedSheets.length) {
    B.push({ type: 'h1', text: 'Plans with pins' });
    for (const s of pinnedSheets) {
      const n = obs.filter((o) => o.sheetId === s.id && o.pin).length;
      B.push({ type: 'image', imageId: 'plan_' + s.id, widthCm: 17, maxHeightCm: 21, name: s.name, alt: s.name, caption: `${s.name}: ${n} pin${n === 1 ? '' : 's'}. Numbers match the observations below.` });
    }
  }

  B.push({ type: 'h1', text: 'Observations' });
  if (!byNo.length) B.push({ type: 'p', text: 'No observations recorded.' });
  for (const o of byNo) {
    B.push({ type: 'h2', text: `${o.no}. ${obsTitle(o)}` });
    if (opts.photoImages && opts.photoImages.has(o.id)) {
      B.push({ type: 'image', imageId: 'photo_' + o.id, widthCm: 12, maxHeightCm: 11, name: photoFileName(o), alt: obsTitle(o) });
    }
    const rows = [
      ['Severity', { text: o.severity, color: SEV_COLOR[o.severity].fg.slice(1), bold: true }],
      ['Where', whereText(o, sheetsById)],
      ['Taken', localStamp(o.capturedAt)],
      ['Photo file', photoFileName(o)]
    ];
    if (o.tags && o.tags.length) rows.push(['Tags', o.tags.join(', ')]);
    if ((o.note || '').trim()) rows.push(['Note', o.note.trim()]);
    if ((o.action || '').trim()) rows.push(['Action', o.action.trim() + (o.owner ? ` (owner: ${o.owner})` : '') + (o.due ? ` (due ${o.due})` : '')]);
    if (o.gps) rows.push(['GPS', `${o.gps.lat.toFixed(6)}, ${o.gps.lon.toFixed(6)} (±${o.gps.acc} m)`]);
    B.push({ type: 'table', labelCol: true, widths: [0.2, 0.8], rows });
  }

  const acts = byNo.filter((o) => (o.action || '').trim());
  B.push({ type: 'h1', text: 'Action items' });
  if (acts.length) {
    B.push({
      type: 'table', header: true, widths: [0.07, 0.45, 0.2, 0.14, 0.14],
      rows: [['#', 'Action', 'Owner', 'Due', 'Severity'], ...acts.map((o) => [String(o.no), o.action.trim(), o.owner || '', o.due || '', o.severity])]
    });
  } else {
    B.push({ type: 'p', text: 'No action items recorded.' });
  }

  const t = timing(visit);
  B.push({ type: 'h2', text: 'Report timing' });
  B.push({ type: 'p', text: t.sentence, size: 18, color: '4B5A68' });
  return B;
}

// Minutes from the end of the visit to a finished report: the entry's measured evidence.
export function timing(visit) {
  const end = visit.finishedAt;
  const rep = visit.reportAt;
  const exp = visit.exportedAt;
  const toReport = minutesBetween(end, rep);
  const toExport = minutesBetween(end, exp);
  let sentence;
  if (end && rep) sentence = `Visit finished at ${localStamp(end)}. This report was made at ${localStamp(rep)}, ${toReport} minutes later (timestamps logged by the app).`;
  else if (end) sentence = `Visit finished at ${localStamp(end)}. Report made at ${localStamp(Date.now())}.`;
  else sentence = 'Visit not marked as finished yet.';
  return { end, rep, exp, toReport, toExport, sentence };
}
