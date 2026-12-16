// Report draft made by simple rules on the phone. NOT AI: it is clearly marked so, and the user edits it.
// The AI write-up stays a later step (Python script on the PC), as in the plan.
import { SEV_RANK, SEVERITIES, niceDate } from './util.js';

export const DRAFT_MARK = 'Auto-draft (rules, no AI yet). Check and edit before sending.';

export function sortObs(obs) {
  return [...obs].sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9) || a.no - b.no);
}

export function obsTitle(o) {
  if (o.title && o.title.trim()) return o.title.trim();
  const n = (o.note || '').trim().split(/[.\n!?]/)[0].trim();
  if (n) return n.length > 70 ? n.slice(0, 67) + '…' : n;
  return (o.tags && o.tags[0]) ? o.tags[0] : 'Photo ' + o.no;
}

export function countBySeverity(obs) {
  const c = {};
  for (const s of SEVERITIES) c[s] = 0;
  for (const o of obs) c[o.severity] = (c[o.severity] || 0) + 1;
  return c;
}

export function whereText(o, sheetsById) {
  const sh = sheetsById[o.sheetId];
  const parts = [];
  if (sh) parts.push(sh.name);
  if (o.gridRef) parts.push('grid ' + o.gridRef);
  if (!o.gridRef && o.gps && sh && sh.kind === 'outdoor') parts.push(`GPS ±${o.gps.acc} m`);
  if (!sh && o.gps) parts.push(`GPS ${o.gps.lat.toFixed(5)}, ${o.gps.lon.toFixed(5)} (±${o.gps.acc} m)`);
  return parts.join(', ') || 'Location not set';
}

export function makeSummary(visit, obs, sheets) {
  const sheetsById = Object.fromEntries(sheets.map((s) => [s.id, s]));
  const c = countBySeverity(obs);
  const lines = [];
  const urgent = c.Safety + c.Critical;
  const sevText = SEVERITIES.slice().reverse().filter((s) => c[s]).map((s) => `${c[s]} ${s}`).join(', ');
  lines.push(`${visit.site || 'Site'} visit on ${niceDate(visit.startedAt || visit.createdAt)}: ${obs.length} observation${obs.length === 1 ? '' : 's'}${sevText ? ' (' + sevText + ')' : ''}.`);
  if (urgent) lines.push(`${urgent} item${urgent === 1 ? ' needs' : 's need'} attention first (Safety or Critical).`);
  else if (obs.length) lines.push('No Safety or Critical items were recorded.');

  const usedSheets = [...new Set(obs.map((o) => o.sheetId).filter(Boolean))].map((id) => sheetsById[id]).filter(Boolean);
  if (usedSheets.length) lines.push('Areas covered: ' + usedSheets.map((s) => s.name).join('; ') + '.');

  const tagCount = {};
  for (const o of obs) for (const t of o.tags || []) tagCount[t] = (tagCount[t] || 0) + 1;
  const topTags = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (topTags.length) lines.push('Most items concern: ' + topTags.map(([t, n]) => `${t} (${n})`).join(', ') + '.');

  const actions = obs.filter((o) => (o.action || '').trim());
  if (actions.length) lines.push(`${actions.length} action item${actions.length === 1 ? '' : 's'} recorded.`);
  const noLoc = obs.filter((o) => !o.sheetId || !o.pin).length;
  if (noLoc) lines.push(`${noLoc} photo${noLoc === 1 ? ' has' : 's have'} no pin on a plan yet.`);
  return lines.join(' ');
}

export function fixFirst(obs) {
  return sortObs(obs).filter((o) => o.severity === 'Safety' || o.severity === 'Critical' || o.severity === 'Major');
}
