'use client';
import { Children, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { DndContext, MouseSensor, TouchSensor, pointerWithin, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import type { CollisionDetection, DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import ShareControl from '@/components/shares/ShareControl';
import { useContentItems, type NewItem } from '@/lib/useContentItems';
import {
  COLUMNS, movePatch, placeOf, postedLine, reviewQueue, sgNow, shortsGroups, splitName, type ColumnId, type Place,
} from '@/lib/director';
import type { ContentItem, ContentItemType } from '@/lib/types';
import { CalendarGrid } from './CalendarView';
import s from './director.module.css';

type Filter = 'ALL' | 'TURN' | ContentItemType;
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'ALL', label: 'All' }, { id: 'TURN', label: 'Your turn' }, { id: 'lf', label: 'LF' }, { id: 'sf', label: 'SF' },
  { id: 'lts', label: 'LTS' }, { id: 'ad', label: 'AD' }, { id: 'vsl', label: 'VSL' }, { id: 'other', label: 'Others' },
];
const PROJECTS: { id: ContentItemType; label: string }[] = [
  { id: 'lf', label: 'Long form' }, { id: 'sf', label: 'Short form' }, { id: 'ad', label: 'AD' },
  { id: 'vsl', label: 'VSL' }, { id: 'other', label: 'Others' },
];
const SHOW = 5;
// Never cut short: a hidden card here is work nobody sees waiting.
const SHOW_ALL: ColumnId[] = ['edit', 'review'];

// One card on the board: a video, or all the shorts cut from one long video.
interface Entry { id: string; href: string; code: string; title: string; place: Place; type: ContentItemType; item?: ContentItem; text: string }

// Whatever the pointer is on. Cards scrolled out of sight keep their place on the
// page, so nothing counts unless the pointer is inside a column.
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const col = hits.find((h) => COLUMNS.some((c) => c.id === h.id));
  return col ? hits : [];
};

function BoardCard({ e, justDragged }: { e: Entry; justDragged: React.RefObject<boolean> }) {
  const router = useRouter();
  const canDrag = !!e.item && !['sched', 'posted', 'arch'].includes(e.place.col);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: e.id, disabled: { draggable: !canDrag } });
  return (
    <a
      ref={setNodeRef} href={e.href} draggable={false} data-drag={isDragging || undefined} {...attributes} {...(canDrag ? listeners : {})} role="link"
      className={`${s.card} ${e.place.bad ? s.bad : e.place.yours ? s.yours : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.45 : 1, touchAction: 'manipulation' }}
      onClick={(ev) => {
        if (ev.metaKey || ev.ctrlKey) return;
        ev.preventDefault();
        if (!justDragged.current) router.push(e.href);
      }}
    >
      {e.code && <b>{e.code}</b>}
      <span className={s.title}>{e.title}</span>
      <span className={s.line}>{e.place.line}</span>
    </a>
  );
}

function Column({ id, label, entries, open, onOpen, children, justDragged }: {
  id: ColumnId; label: string; entries: Entry[]; open: boolean; onOpen: () => void; children?: React.ReactNode; justDragged: React.RefObject<boolean>;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const empty = entries.length === 0 && Children.toArray(children).length === 0;
  const long = entries.length > SHOW && !SHOW_ALL.includes(id);
  const shown = open || !long ? entries : entries.slice(0, SHOW);
  const [tip, setTip] = useState(false);
  return (
    <section ref={setNodeRef} data-col={id} aria-label={label} className={`${s.col} ${isOver ? s.over : ''} ${empty ? s.empty : ''}`}>
      <div className={s.colhead}>
      <h2>{label}{entries.length > 0 && <span>{entries.length}</span>}
        {id === 'ready' && <> <button type="button" className={s.info} aria-label="How the order works" aria-expanded={tip} onClick={() => setTip(!tip)}>i</button></>}
      </h2>
      {tip && <div className={s.sm}>Put a card here and the agent edits it. The top one goes first. Drag to change the order.</div>}
      {children}
      </div>
      {empty && <span className={s.none}>None</span>}
      {entries.length > 0 && <div className={s.list}>
      <SortableContext items={shown.map((e) => e.id)} strategy={verticalListSortingStrategy}>
        {shown.map((e) => <BoardCard key={e.id} e={e} justDragged={justDragged} />)}
      </SortableContext>
      {long && <button type="button" className={s.more} onClick={onOpen}>{open ? 'Show less' : `Show all ${entries.length}`}</button>}
      </div>}
    </section>
  );
}

function AddForm({ mode, onClose, onAdd }: {
  mode: 'script' | 'film'; onClose: () => void; onAdd: (type: ContentItemType, title: string, extra: NewItem) => Promise<ContentItem | null>;
}) {
  const [type, setType] = useState<ContentItemType | ''>('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [where, setWhere] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    if (!type) return setErr('Choose a project.');
    if (!title.trim()) return setErr('Give it a title.');
    if (mode === 'film' && !/^(https:\/\/drive\.google\.com\/|\/)/.test(where.trim())) return setErr('Paste a Google Drive link, or a file location from the Mac mini.');
    setBusy(true); setErr('');
    const made = await onAdd(type, title.trim(), mode === 'script'
      ? { body_md: text.trim() || undefined }
      : { raw_footage: where.trim(), stage: 'Post Production', status: 'not started', body_md: text.trim() ? `## Editing Briefs\n\n${text.trim()}` : undefined });
    setBusy(false);
    if (!made) setErr('That didn’t save. Please try again.');
  }
  return (
    <div className={s.form}>
      <b>{mode === 'script' ? 'New script' : 'Add a video you already filmed'}</b>
      <label className={s.lab}>Project
        <select className={s.field} value={type} onChange={(e) => setType(e.target.value as ContentItemType)}>
          <option value="">Choose one</option>
          {PROJECTS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      <label className={s.lab}>Title<input className={s.field} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      {mode === 'film' && (
        <label className={s.lab}>Storage Location
          <input className={s.field} value={where} onChange={(e) => setWhere(e.target.value)} placeholder="Send Drive link or file location" />
          <span className={s.sm}>On the Mac mini: click the file, press Option + Command + C, then paste. On your MacBook: put it in Drive first.</span>
        </label>
      )}
      <label className={s.lab}>{mode === 'script' ? 'Script (you can add it later)' : 'Editing brief (only if you want it a certain way)'}
        <textarea className={s.field} rows={mode === 'script' ? 7 : 3} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {err && <span className={s.err} role="alert">{err}</span>}
      <div className={s.row}>
        <button type="button" className={s.b1} onClick={save} disabled={busy}>{busy ? 'Saving…' : mode === 'script' ? 'Save script' : 'Send to agent'}</button>
        <button type="button" className={s.b2} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export default function ContentDirector() {
  const initial = useSearchParams().get('f');
  const { items, loading, addItem, updateItem } = useContentItems(undefined, { instant: true });
  const [filter, setFilter] = useState<Filter>(FILTERS.find((f) => f.id === initial)?.id ?? 'ALL');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<Partial<Record<ColumnId, boolean>>>({});
  const [tip, setTip] = useState(false);
  const [adding, setAdding] = useState<'script' | 'film' | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const justDragged = useRef(false);
  const board = useRef<HTMLDivElement>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  // On a phone the columns sit side by side, so open on the one that needs him.
  useEffect(() => {
    const b = board.current;
    const col = b?.querySelector<HTMLElement>('[data-col=review]');
    if (b && col?.offsetWidth && window.matchMedia('(max-width:700px)').matches) {
      b.scrollLeft += col.getBoundingClientRect().left - b.getBoundingClientRect().left - 16;
    }
  }, [loading, filter]);

  const now = sgNow();
  const queue = reviewQueue(items, now);
  const groups = useMemo(() => shortsGroups(items, now), [items, now]);
  const entries = useMemo<Entry[]>(() => {
    const grouped = new Set(groups.flatMap((g) => g.clips.map((c) => c.id)));
    const single = items.filter((i) => !grouped.has(i.id)).map((i): Entry => ({
      id: i.id, href: `/media/item/${i.id}`, ...splitName(i), place: placeOf(i, now), type: i.type, item: i, text: `${i.name} ${i.body_md}`,
    }));
    const shorts = groups.map((g): Entry => {
      const n = splitName(g.source);
      return {
        id: `shorts-${g.source.id}`, href: `/media/shorts/${g.source.id}`, code: `${n.code} LTS`,
        title: `${n.title}, ${g.clips.length} ${g.clips.length === 1 ? 'clip' : 'clips'}`, place: g.place, type: 'lts',
        text: g.clips.map((c) => `${c.name} ${c.body_md}`).join(' '),
      };
    });
    return [...shorts, ...single];
  }, [items, groups, now]);

  const q = find.trim().toLowerCase();
  const shown = entries.filter((e) => (filter === 'ALL' || (filter === 'TURN' ? e.place.yours : e.type === filter))
    && (!q || `${e.code} ${e.title} ${e.text}`.toLowerCase().includes(q)));
  const turns = entries.filter((e) => e.place.yours).length;

  function say(text: string, undo?: () => void) {
    if (timer.current) clearTimeout(timer.current);
    setToast({ text, undo });
    timer.current = setTimeout(() => setToast(null), 7000);
  }
  function choose(f: Filter) {
    setFilter(f);
    window.history.replaceState(null, '', f === 'ALL' ? '/media' : `/media?f=${f}`);
  }

  async function dropped(ev: DragEndEvent) {
    setTimeout(() => { justDragged.current = false; }, 50);
    const item = items.find((i) => i.id === ev.active.id);
    const overId = ev.over?.id as string | undefined;
    if (!item || !overId || overId === item.id) return;
    const from = placeOf(item, now).col;
    const to = COLUMNS.find((c) => c.id === overId)?.id ?? entries.find((e) => e.id === overId)?.place.col;
    if (!to) return;
    let patch: Partial<ContentItem> = {};
    if (to !== from) {
      const r = movePatch(item, to);
      if ('problem' in r) return say(r.problem);
      patch = r;
    }
    // Order only matters in Ready to edit, or when he reorders inside one column.
    const reorder = to === 'ready' || to === from;
    const list = reorder ? entries.filter((e) => e.item && e.place.col === to && e.id !== item.id).map((e) => e.item!) : [];
    const at = list.findIndex((i) => i.id === overId);
    list.splice(at < 0 ? list.length : at, 0, item);
    const before = list.map((i) => ({ id: i.id, sort_order: i.sort_order }));
    const back: Partial<ContentItem> = { stage: item.stage, status: item.status, agent_note: item.agent_note };
    const saved = await Promise.all(list.map((i, n) => (i.id === item.id
      ? updateItem(i.id, reorder ? { ...patch, sort_order: n } : patch)
      : i.sort_order === n ? i : updateItem(i.id, { sort_order: n }))));
    if (saved.some((r) => !r)) return say('That move didn’t save. Please try again.');
    if (to !== from) {
      say(`Moved to ${COLUMNS.find((c) => c.id === to)!.label}.`, () => {
        setToast(null);
        before.forEach((b) => { if (b.id === item.id || b.sort_order !== null) updateItem(b.id, { sort_order: b.sort_order, ...(b.id === item.id ? back : {}) }); });
      });
    }
  }

  async function add(type: ContentItemType, title: string, extra: NewItem) {
    const made = await addItem(type, title, extra);
    if (made) { setAdding(null); say(`${splitName(made).code} saved.`); }
    return made;
  }

  return (
    <div className={s.wrap}>
      <div className={s.panel}>
        <div className={s.top}>
        <div className={s.head}>
          <h1>Content Director</h1>
          <button type="button" className={s.info} aria-label="How to use Content Director" aria-expanded={tip} onClick={() => setTip(!tip)}>i</button>
          {tip && (
            <div className={s.tip}>
              <b>How to use this</b>
              <ol>
                <li><b>Script.</b> Tap <b>+ New script</b> and write it.</li>
                <li><b>Film.</b> Move the card to Filming. When you&rsquo;re done, add the video and tap <b>Send to agent</b>.</li>
                <li><b>Review.</b> Approve the edit or leave notes.</li>
                <li><b>Say yes.</b> Check the post text and date. Nothing goes out before that.</li>
                <li><b>Make shorts.</b> Open any long video and tap <b>Make shorts</b>.</li>
              </ol>
              <span>A <b>blue dot</b> means it&rsquo;s your turn. Tap <b>Your turn</b> to see only those.</span>
              <span>For now, tell Jarvis &ldquo;start&rdquo; in chat to get the waiting cards edited.</span>
              <button type="button" className={s.lkb} style={{ justifySelf: 'start' }} onClick={() => setTip(false)}>Close</button>
            </div>
          )}
        </div>
        {!loading && <div className={s.goal}>{postedLine(items, now)}</div>}
        {queue.length > 0 && <Link href={`/media/item/${queue[0].id}?review=1`} className={s.b1}>Review {queue.length} {queue.length === 1 ? 'video' : 'videos'}</Link>}
        </div>
        <div className={s.bar}>
          <div className={s.filt} role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => choose(f.id)}>
                {f.label}{f.id === 'TURN' && turns > 0 && <>{' '}<b>{turns}</b></>}
              </button>
            ))}
          </div>
          <input type="search" className={s.field} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search titles and scripts" aria-label="Search titles and scripts" />
          <ShareControl type="cms" align="right" />
        </div>
        {adding && <AddForm key={adding} mode={adding} onClose={() => setAdding(null)} onAdd={add} />}

        {loading ? <span className={s.sm}>Loading…</span> : filter === 'lts' ? (
          <div className={s.sheet}>
            {groups.map((g) => {
              const n = splitName(g.source);
              const clips = g.clips.filter((c) => !q || `${c.name} ${c.body_md}`.toLowerCase().includes(q));
              return clips.length > 0 && <div key={g.source.id} className={s.grp}><h2>{n.code} {n.title}</h2><ClipRows clips={clips} now={now} /></div>;
            })}
            {shown.some((e) => e.item) && <div className={s.grp}><h2>Not from a long video</h2><ClipRows clips={shown.flatMap((e) => e.item ?? [])} now={now} /></div>}
          </div>
        ) : q && shown.length === 0 ? <span className={s.sm}>No matches</span> : (
          <DndContext sensors={sensors} collisionDetection={underPointer} onDragStart={() => { justDragged.current = true; }} onDragEnd={dropped} onDragCancel={() => { justDragged.current = false; }}>
            <div className={s.board} ref={board}>
              {COLUMNS.map((c) => (
                <Column
                  key={c.id} id={c.id} label={c.label} justDragged={justDragged}
                  entries={shown.filter((e) => e.place.col === c.id).sort((a, b) => Number(b.place.yours) - Number(a.place.yours))}
                  open={!!open[c.id] || !!q} onOpen={() => setOpen((o) => ({ ...o, [c.id]: !o[c.id] }))}
                >
                  {c.id === 'script' && <button type="button" className={s.newb} onClick={() => setAdding('script')}>+ New script</button>}
                  {c.id === 'film' && <button type="button" className={s.newb} onClick={() => setAdding('film')}>+ Add video</button>}
                </Column>
              ))}
            </div>
          </DndContext>
        )}
        <div className={s.cal}>
          <CalendarGrid items={items} loading={loading} updateItem={updateItem} title="Calendar" />
        </div>
      </div>
      {toast && <div className={s.toast} role="status">{toast.text}{toast.undo && <button type="button" onClick={toast.undo}>Undo</button>}</div>}
    </div>
  );
}

export function ClipRows({ clips, now }: { clips: ContentItem[]; now: string }) {
  const rows = clips.map((c) => ({ c, n: splitName(c), p: placeOf(c, now) }))
    .sort((a, b) => Number(b.p.yours) - Number(a.p.yours) || a.n.code.localeCompare(b.n.code));
  return (
    <div className={s.rows}>
      {rows.map(({ c, n, p }) => (
        <Link key={c.id} href={`/media/item/${c.id}`}>
          <div>{n.code && `${n.code} `}{n.title}</div>
          <span className={p.yours ? s.turn : s.sm}>{p.yours ? p.line : COLUMNS.find((x) => x.id === p.col)!.label}</span>
        </Link>
      ))}
    </div>
  );
}
