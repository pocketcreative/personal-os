'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { useContentItems } from '@/lib/useContentItems';
import { splitName } from '@/lib/director';
import { useShareContext } from '@/lib/shareContext';
import {
  CONFLICT_WINDOW_MINUTES, itemScheduledTime, timeToMinutes, type ContentItem,
} from '@/lib/types';

// Same-day items whose times land within CONFLICT_WINDOW_MINUTES of each
// other -- the real thing Brendan's trying to catch (two videos posting at
// effectively the same time). Items with no time set are never flagged
// against each other (nothing to compare).
function conflictingIds(dayItems: ContentItem[]): Set<string> {
  const timed = dayItems
    .map((it) => ({ id: it.id, lf: it.type === 'lf', minutes: timeToMinutes(it.post_time) }))
    .filter((x): x is { id: string; lf: boolean; minutes: number } => x.minutes != null);
  const flagged = new Set<string>();
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      // A long video goes to YouTube and a short to Instagram, so they never clash.
      if (timed[i].lf === timed[j].lf && Math.abs(timed[i].minutes - timed[j].minutes) <= CONFLICT_WINDOW_MINUTES) {
        flagged.add(timed[i].id);
        flagged.add(timed[j].id);
      }
    }
  }
  return flagged;
}

// The one real capability Notion couldn't give: every type together by Post
// Date, from a single query (content_items has a `type` column, not 5
// separate databases) -- no UNION, no per-database embed.
function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Read only on the public /share/[token] CMS view (no drag, no click
// through) -- see CalendarView's own note on why: rescheduling a post date
// has no share-scoped route (it's the one field that can trigger a live
// Zernio reschedule), and editing an item is already fully available from
// the Board/Table views above, so the calendar stays a plain read-only
// schedule there rather than growing a second edit surface for the same
// data.
// disableDrag: used on the mobile day-detail panel, where touch drag
// reordering on a tiny calendar grid is a bad interaction (Brendan hasn't
// asked for mobile drag) -- but tapping through to the item page should
// still work there, independent of readOnly (share mode).
function DraggableItemPill({ item, conflict, readOnly, disableDrag, codes }: { item: ContentItem; conflict: boolean; readOnly: boolean; disableDrag?: boolean; codes?: boolean }) {
  const solid = codes && item.type === 'lf' && !conflict;
  const router = useRouter();
  // A scheduled long video's date lives on YouTube. Moving it here would not move it there.
  const locked = item.type === 'lf' && item.stage === 'Scheduled';
  const dragDisabled = readOnly || !!disableDrag || locked;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: item.id, disabled: dragDisabled });
  const time = itemScheduledTime(item);
  return (
    <div
      ref={setNodeRef}
      {...(dragDisabled ? {} : listeners)}
      {...(dragDisabled ? {} : attributes)}
      title={conflict ? 'Same (or near-same) time as another item this day' : undefined}
      onClick={readOnly ? undefined : () => router.push(`/media/item/${item.id}`)}
      style={{
        opacity: isDragging ? 0.3 : 1, cursor: readOnly ? 'default' : isDragging ? 'grabbing' : disableDrag || locked ? 'pointer' : 'grab',
        padding: '3px 7px', borderRadius: 6,
        background: solid ? 'var(--blue, #024ADD)' : conflict ? 'rgba(179,38,30,.08)' : 'var(--soft, rgba(2,74,221,.08))',
        border: conflict ? '1px solid rgba(179,38,30,.35)' : '1px solid rgba(2,74,221,.15)',
        marginBottom: 3, touchAction: 'manipulation',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 5 }}>
        <span style={{ font: "700 11.5px 'Inter Tight', sans-serif", color: solid ? '#fff' : 'var(--blue, #024ADD)' }}>
          {splitName(item).code || item.type.toUpperCase()}
        </span>
        {time && (
          <span style={{ font: "600 11px 'Inter Tight', sans-serif", color: solid ? '#dbe6ff' : conflict ? '#b3261e' : 'rgba(2,74,221,.7)', whiteSpace: 'nowrap' }}>
            {conflict ? '⚠️ ' : ''}{time}
          </span>
        )}
      </div>
      <span style={{ display: 'block', font: "500 12.5px 'Inter Tight', sans-serif", color: solid ? '#fff' : 'var(--ink, #111)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {splitName(item).title}
      </span>
    </div>
  );
}

function DroppableDay({ date, inMonth, children }: { date: string; inMonth: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: date });
  const today = isoDate(new Date()) === date;
  return (
    <div ref={setNodeRef} style={{
      minHeight: 96, borderRadius: 9, padding: 8,
      background: isOver ? 'var(--soft, rgba(2,74,221,.08))' : inMonth ? 'var(--card, #fff)' : 'var(--track, rgba(17,17,17,.015))',
      border: isOver ? '1px solid rgba(2,74,221,.35)' : today ? '1px solid rgba(2,74,221,.3)' : '1px solid var(--line, rgba(17,17,17,.06))',
      transition: 'background .12s ease, border-color .12s ease',
    }}>
      <div style={{
        font: "600 13px 'Inter Tight', sans-serif",
        color: inMonth ? (today ? 'var(--blue, #024ADD)' : 'var(--ink, #111)') : 'var(--none, rgba(17,17,17,.25))', marginBottom: 4,
      }}>
        {Number(date.slice(-2))}
      </div>
      {children}
    </div>
  );
}

// Compact mobile day cell: day number + up to 3 small dots (red if that
// item is flagged as a time conflict, blue otherwise) plus a "+N" overflow
// count -- a full item pill doesn't fit a ~40px cell, a dot/count still
// shows "something's here" at a glance. Tapping opens the detail panel
// below the grid instead of cramming content into the cell itself.
function MobileDayCell({
  date, inMonth, dayItems, flagged, selected, onSelect, codes,
}: {
  date: string; inMonth: boolean; dayItems: ContentItem[]; flagged: Set<string>; selected: boolean; onSelect: () => void; codes?: boolean;
}) {
  const today = isoDate(new Date()) === date;
  const maxDots = codes ? 2 : 3;
  const visible = dayItems.slice(0, maxDots);
  const extra = dayItems.length - visible.length;
  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        minHeight: 44, borderRadius: 7, padding: '4px 2px 5px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
        background: selected ? 'rgba(2,74,221,.1)' : inMonth ? 'var(--card, #fff)' : 'var(--track, rgba(17,17,17,.015))',
        border: selected ? '1.5px solid #024ADD' : today ? '1px solid rgba(2,74,221,.35)' : '1px solid var(--line, rgba(17,17,17,.06))',
        cursor: 'pointer', WebkitTapHighlightColor: 'transparent', appearance: 'none', font: 'inherit',
      }}
    >
      <span style={{
        font: "700 11px 'Inter Tight', sans-serif",
        color: inMonth ? (today ? 'var(--blue, #024ADD)' : 'var(--ink, #111)') : 'rgba(17,17,17,.3)',
      }}>
        {Number(date.slice(-2))}
      </span>
      <div style={{ display: 'flex', flexDirection: codes ? 'column' : 'row', alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center', gap: 2, minHeight: 5 }}>
        {visible.map((it) => (codes ? (
          <span key={it.id} style={{
            font: "700 9.5px 'Inter Tight', sans-serif", letterSpacing: '-.02em', lineHeight: 1, borderRadius: 4, padding: '3px 0', width: '100%', textAlign: 'center',
            background: it.type === 'lf' ? 'var(--blue, #024ADD)' : 'var(--soft, #e8effe)', color: it.type === 'lf' ? '#fff' : 'var(--blue, #024ADD)',
          }}>{splitName(it).code || it.type.toUpperCase()}</span>
        ) : (
          <span key={it.id} style={{
            width: 5, height: 5, borderRadius: '50%',
            background: flagged.has(it.id) ? '#b3261e' : 'var(--blue, #024ADD)',
          }} />
        )))}
        {extra > 0 && (
          <span style={{ font: "700 7px 'Inter Tight', sans-serif", color: 'rgba(2,74,221,.7)', lineHeight: 1 }}>+{extra}</span>
        )}
      </div>
    </button>
  );
}

// Fetches its own light list. A page that already holds the items renders
// CalendarGrid directly instead, so the list is not downloaded twice.
const navButton: React.CSSProperties = {
  width: 36, height: 36, display: 'grid', placeItems: 'center', background: 'var(--card, #fff)', border: '1px solid var(--line2, rgba(17,17,17,.14))',
  borderRadius: 9, cursor: 'pointer', color: 'var(--ink, #111)', font: "600 13px 'Inter Tight', sans-serif",
};
function Chevron({ left }: { left?: boolean }) {
  return <svg width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={left ? 'M6.5 1.5L2 6l4.5 4.5' : 'M1.5 1.5L6 6l-4.5 4.5'} /></svg>;
}

export default function CalendarView() {
  // summary: true -- the calendar only ever reads post_date/post_time/name/
  // type/stage/status (see byDate/conflictingIds/DraggableItemPill above),
  // never body_md, so it skips fetching and discarding the full content of
  // every item across all 5 types on every page load (see useContentItems.ts).
  const list = useContentItems(undefined, { summary: true });
  return <CalendarGrid {...list} />;
}

// month ("2027-01"): show only that month, with no month buttons of its own.
export function CalendarGrid({ items, loading, updateItem, month }: Pick<ReturnType<typeof useContentItems>, 'items' | 'loading' | 'updateItem'> & { month?: string }) {
  const share = useShareContext();
  const [cursor, setCursor] = useState(() => (month ? new Date(`${month}-01T00:00:00`) : new Date()));
  // Mobile day-detail selection -- defaults to today when today falls in
  // the month being viewed, otherwise no day is pre-opened. Resets whenever
  // the viewed month changes (prev/next/Today), so the panel never shows a
  // day that isn't even in the grid on screen.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  useEffect(() => {
    const now = new Date();
    const todayInView = now.getFullYear() === cursor.getFullYear() && now.getMonth() === cursor.getMonth();
    setSelectedDate(todayInView ? isoDate(now) : null);
  }, [cursor]);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  const byDate = useMemo(() => {
    const map = new Map<string, ContentItem[]>();
    for (const it of items) {
      if (!it.post_date) continue;
      const list = map.get(it.post_date) ?? [];
      list.push(it);
      map.set(it.post_date, list);
    }
    return map;
  }, [items]);

  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = new Date(monthStart);
  gridStart.setDate(gridStart.getDate() - gridStart.getDay());
  const days: { date: Date; inMonth: boolean }[] = [];
  const weeks = Math.ceil((monthStart.getDay() + new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()) / 7);
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    days.push({ date: d, inMonth: d.getMonth() === cursor.getMonth() });
  }

  async function handleDragEnd(event: DragEndEvent) {
    if (share) return;
    const date = event.over?.id as string | undefined;
    if (!date) return;
    const item = items.find((i) => i.id === event.active.id);
    if (!item || item.post_date === date) return;
    // Real two-way Zernio sync fires server-side inside PATCH /api/content-items/[id]
    // when this item's Stage is "Scheduled" -- see lib/contentItemsServer.ts.
    await updateItem(item.id, { post_date: date });
  }

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <div style={{ padding: month ? 0 : '0 clamp(14px, 3vw, 44px) 8px' }}>
        {!month && <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setCursor(new Date())} style={{ ...navButton, width: 'auto', padding: '0 14px' }}>Today</button>
          <button type="button" aria-label="Month before" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} style={navButton}><Chevron left /></button>
          <div aria-live="polite" style={{ font: "600 15px 'Inter Tight', sans-serif", color: 'var(--ink, #111)', minWidth: 132, textAlign: 'center' }}>
            {cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </div>
          <button type="button" aria-label="Month after" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} style={navButton}><Chevron /></button>
        </div>}

        {loading ? (
          <div style={{ font: "500 13px 'Inter Tight', sans-serif", color: 'var(--mute, #5d5b54)', padding: '20px 0' }}>Loading…</div>
        ) : (
          <>
            {/* Month grid: desktop only (see .calendar-grid in globals.css). */}
            <div className="calendar-grid">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, marginBottom: 6 }}>
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} style={{ font: "600 12.5px 'Inter Tight', sans-serif", color: 'var(--mute, #5d5b54)', textAlign: 'center' }}>{d}</div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
                {days.map(({ date, inMonth }) => {
                  const key = isoDate(date);
                  const dayItems = byDate.get(key) ?? [];
                  const flagged = conflictingIds(dayItems);
                  return (
                    <DroppableDay key={key} date={key} inMonth={inMonth}>
                      {dayItems.map((it) => <DraggableItemPill key={it.id} item={it} conflict={flagged.has(it.id)} readOnly={!!share} codes={!!month} />)}
                    </DroppableDay>
                  );
                })}
              </div>
            </div>

            {/* Compact day grid: mobile only (see .calendar-agenda in
                globals.css -- name kept, content reworked into a real
                7-column grid so it actually reads as a calendar on a phone,
                not a flat list). No drag here -- touch drag reordering on
                tiny cells is a bad interaction; tap a day to see/open what's
                on it instead, which works everywhere including share. */}
            <div className="calendar-agenda">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, marginBottom: 4 }}>
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                  <div key={i} style={{ font: "700 9px 'Inter Tight', sans-serif", color: 'var(--mute, #5d5b54)', textTransform: 'uppercase', textAlign: 'center' }}>{d}</div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
                {days.map(({ date, inMonth }) => {
                  const key = isoDate(date);
                  const dayItems = byDate.get(key) ?? [];
                  const flagged = conflictingIds(dayItems);
                  return (
                    <MobileDayCell
                      key={key}
                      date={key}
                      inMonth={inMonth}
                      dayItems={dayItems}
                      flagged={flagged}
                      selected={selectedDate === key}
                      codes={!!month}
                      onSelect={() => setSelectedDate(selectedDate === key ? null : key)}
                    />
                  );
                })}
              </div>

              {/* Tapped-day detail panel -- this is the "tap a day to see
                  what's on it" interaction replacing the old flat list. */}
              {selectedDate ? (
                <div style={{ marginTop: 12, padding: '10px', borderRadius: 10, background: 'rgba(17,17,17,.02)', border: '1px solid rgba(17,17,17,.07)' }}>
                  <div style={{ font: "700 11px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.5)', letterSpacing: '.02em', marginBottom: 8 }}>
                    {new Date(`${selectedDate}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                  </div>
                  {(byDate.get(selectedDate) ?? []).length === 0 ? (
                    <div style={{ font: "500 13px 'Inter Tight', sans-serif", color: 'var(--mute, #5d5b54)' }}>Nothing scheduled this day.</div>
                  ) : (
                    (() => {
                      const dayItems = byDate.get(selectedDate) ?? [];
                      const flagged = conflictingIds(dayItems);
                      return dayItems.map((it) => (
                        <DraggableItemPill key={it.id} item={it} conflict={flagged.has(it.id)} readOnly={!!share} disableDrag codes={!!month} />
                      ));
                    })()
                  )}
                </div>
              ) : (
                <div style={{ font: "500 12px 'Inter Tight', sans-serif", color: 'var(--mute, #5d5b54)', padding: '12px 2px 0' }}>Tap a day to see what&apos;s scheduled.</div>
              )}
            </div>
          </>
        )}
      </div>
    </DndContext>
  );
}
