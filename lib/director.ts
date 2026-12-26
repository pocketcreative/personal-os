import type { ContentItem, ContentItemType } from '@/lib/types';
import { finishedClipLink } from '@/lib/clipVideo';

// The Content Director board. Its 9 columns are worked out from the Stage and
// Status a card already has, so there is no second place that says where a card is.
export type ColumnId = 'script' | 'film' | 'ready' | 'edit' | 'review' | 'cap' | 'sched' | 'posted' | 'arch';

export const COLUMNS: { id: ColumnId; label: string }[] = [
  { id: 'script', label: 'Scripting' }, { id: 'film', label: 'Filming' }, { id: 'ready', label: 'Ready to edit' },
  { id: 'edit', label: 'Agent editing' }, { id: 'review', label: 'Your review' }, { id: 'cap', label: 'Captions' },
  { id: 'sched', label: 'Scheduled' }, { id: 'posted', label: 'Posted' }, { id: 'arch', label: 'Archive' },
];
export const TYPE_CODE: Record<ContentItemType, string> = { lf: 'LF', sf: 'SF', lts: 'LTS', ad: 'AD', vsl: 'VSL', other: 'OT' };

// Ads, VSLs and Others never go on the calendar. Once approved they are ready to use.
export const isPosted = (t: ContentItemType) => t === 'lf' || t === 'sf' || t === 'lts';

export interface Place { col: ColumnId; line: string; yours: boolean; bad?: boolean }

const DAY = 86400000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
export const sgNow = (d = new Date()) => new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 16); // "YYYY-MM-DDTHH:MM" in Singapore
export const niceDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function placeOf(i: ContentItem, now: string): Place {
  const today = now.slice(0, 10);
  const done = (line: string): Place => ({
    col: i.post_date && days(i.post_date, today) <= 7 ? 'posted' : 'arch', line, yours: false,
  });
  if (i.status === 'Archive') return { col: 'arch', line: 'Archived', yours: false };
  if (i.posted_footage || ['Completed', 'Broadcast', 'LTS'].includes(i.stage)) {
    return done(i.post_date ? `Posted ${niceDate(i.post_date)}` : 'Posted');
  }
  if (i.stage === 'Scheduled') {
    if (!isPosted(i.type)) return done('Ready to use');
    if (i.zernio_post_ids.some((r) => r.status !== 'scheduled')) return { col: 'sched', line: 'Didn’t get booked. Open to see why', yours: true, bad: true };
    if (!i.post_date) return { col: 'sched', line: 'Pick a date', yours: true };
    if (`${i.post_date}T${(i.post_time ?? '09:00').slice(0, 5)}` > now) return { col: 'sched', line: `Booked for ${niceDate(i.post_date)}`, yours: false };
    return { ...done('Check it’s live, then add the link'), yours: days(i.post_date, today) <= 7 };
  }
  if (i.stage === 'Post Production' || i.stage === 'Selected Clips' || i.stage === 'Draft Clips') {
    if (i.status === 'To Review') return { col: 'review', line: 'Ready to watch', yours: true };
    if (i.status === 'not started') return { col: 'ready', line: 'Waiting for the agent', yours: false };
    if (i.status === 'Complete') {
      if (i.caption && i.post_date && i.type !== 'lf') return { col: 'sched', line: 'Check it and say yes', yours: true };
      return { col: 'cap', line: i.agent_note ?? 'Approved', yours: false };
    }
    return { col: 'edit', line: i.agent_note ?? 'Not finished yet', yours: false };
  }
  if (i.stage === 'Production') {
    return i.raw_footage ? { col: 'film', line: 'Send to agent', yours: true } : { col: 'film', line: 'Filming now', yours: false };
  }
  return { col: 'script', line: 'Script', yours: false };
}

// "AD 1 (Lead Quality)" -> AD01 + Lead Quality. "LF21: How to" -> LF21 + How to.
export function splitName(i: Pick<ContentItem, 'type' | 'name'>): { code: string; title: string } {
  const m = new RegExp(`^${TYPE_CODE[i.type]}\\s*(\\d+)\\b[\\s:.-]*(.*)$`, 'i').exec(i.name);
  if (!m) return { code: '', title: i.name.replace(new RegExp(`^${TYPE_CODE[i.type]}\\s*:\\s*`, 'i'), '') };
  const title = /^\([^()]*\)$/.test(m[2]) ? m[2].slice(1, -1) : m[2];
  return { code: `${TYPE_CODE[i.type]}${m[1].replace(/^0+(?=\d)/, '').padStart(2, '0')}`, title };
}

export function numberedName(type: ContentItemType, title: string, existing: string[]): string {
  if (splitName({ type, name: title }).code) return title;
  const top = Math.max(0, ...existing.map((name) => Number(splitName({ type, name }).code.replace(/\D/g, '')) || 0));
  return `${TYPE_CODE[type]}${String(top + 1).padStart(2, '0')}: ${title}`;
}

// Where a card may be moved by hand. Never Scheduled: only his yes puts a post there.
export const MOVE_TO: ColumnId[] = ['script', 'film', 'ready', 'cap'];

export function movePatch(i: ContentItem, to: ColumnId): Partial<ContentItem> | { problem: string } {
  const clip = i.type === 'lts';
  if (to === 'script' && !clip) return { stage: 'Draft', status: 'In Progress' };
  if (to === 'film' && !clip) return { stage: 'Production', status: 'In Progress' };
  if (to === 'ready') {
    if (!clip && !i.raw_footage) return { problem: 'Add the filmed video first, then send it to the agent.' };
    return { stage: 'Post Production', status: 'not started', agent_note: null };
  }
  if (to === 'cap') {
    if (!isPosted(i.type)) return { problem: 'This one doesn’t need captions. Approve it instead.' };
    if (!finishedClipLink(i)) return { problem: 'Add the finished video first. Open the card and tap “I’ve edited this”.' };
    return { stage: 'Post Production', status: 'Complete' };
  }
  return { problem: 'Cards can’t be dragged there. Open the card instead.' };
}

export function approvePatch(i: ContentItem, today: string): Partial<ContentItem> {
  return isPosted(i.type)
    ? { status: 'Complete', agent_note: null }
    : { stage: 'Scheduled', status: 'Complete', platforms: [], post_date: today, agent_note: null };
}

// Shorts share one line, 1 a day.
export function nextFreeDate(all: ContentItem[], today: string, selfId?: string): string {
  const taken = new Set(all.filter((i) => i.id !== selfId && (i.type === 'sf' || i.type === 'lts')).map((i) => i.post_date));
  let d = addDays(today, 1);
  while (taken.has(d)) d = addDays(d, 1);
  return d;
}

export interface ShortsGroup { source: ContentItem; clips: ContentItem[]; place: Place }

// All the shorts cut from one long video share one card, in the earliest column that needs someone.
export function shortsGroups(all: ContentItem[], now: string): ShortsGroup[] {
  const order: ColumnId[] = ['review', 'edit', 'ready', 'cap', 'sched', 'posted', 'arch'];
  const words: Partial<Record<ColumnId, string>> = { review: 'to review', edit: 'editing', ready: 'waiting', cap: 'in captions', sched: 'scheduled', posted: 'posted', arch: 'archived' };
  return all.filter((i) => i.type === 'lf').flatMap((source) => {
    const clips = all.filter((c) => c.type === 'lts' && c.source_item_id === source.id);
    if (!clips.length) return [];
    const places = clips.map((c) => placeOf(c, now));
    const count = (c: ColumnId) => places.filter((p) => p.col === c).length;
    const yours = places.find((p) => p.yours);
    return [{
      source, clips,
      place: {
        col: yours?.col ?? order.find((c) => count(c) > 0) ?? 'arch',
        line: order.filter((c) => count(c) > 0).map((c) => `${count(c)} ${words[c]}`).join(', '),
        yours: !!yours,
      },
    }];
  });
}

// The goal he set for a month. A month he hasn't touched keeps the last goal he set before it.
export type GoalKind = 'lf' | 'shorts';
export type Goals = Record<string, number>; // "2027-01:lf" -> 4
const FIRST_GOAL: Record<GoalKind, number> = { lf: 4, shorts: 30 };
export function goalFor(goals: Goals, month: string): Record<GoalKind, number> {
  const pick = (kind: GoalKind) => {
    const set = Object.keys(goals).filter((k) => k.endsWith(`:${kind}`) && k.slice(0, 7) <= month).sort();
    return set.length ? goals[set[set.length - 1]] : FIRST_GOAL[kind];
  };
  return { lf: pick('lf'), shorts: pick('shorts') };
}
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const monthName = (month: string, style: 'short' | 'long') => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: style, timeZone: 'UTC' });

// Posted, or really scheduled. A date on a card that isn't scheduled yet doesn't count.
export function monthCount(all: ContentItem[], now: string, month: string): Record<GoalKind, number> {
  const out = { lf: 0, shorts: 0 };
  for (const i of all) {
    if (!isPosted(i.type) || !i.post_date?.startsWith(month) || i.status === 'Archive') continue;
    const p = placeOf(i, now);
    if (['posted', 'arch'].includes(p.col) || (i.stage === 'Scheduled' && !p.bad)) out[i.type === 'lf' ? 'lf' : 'shorts'] += 1;
  }
  return out;
}

// Everything waiting for his eyes, quick ones first, for going through them one after another.
export function reviewQueue(all: ContentItem[], now: string): ContentItem[] {
  const order: ContentItemType[] = ['sf', 'lts', 'ad', 'vsl', 'other', 'lf'];
  return all.filter((i) => placeOf(i, now).col === 'review')
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.name.localeCompare(b.name, 'en', { numeric: true }));
}
export function nextToReview(queue: ContentItem[], id: string): ContentItem | null {
  const rest = queue.slice(queue.findIndex((i) => i.id === id) + 1).concat(queue).filter((i) => i.id !== id);
  return rest[0] ?? null;
}
