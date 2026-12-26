'use client';
import { useEffect, useRef, useState } from 'react';
import { addMonths, goalFor, monthCount, monthName, type Goals, type GoalKind } from '@/lib/director';
import type { useContentItems } from '@/lib/useContentItems';
import { CalendarGrid } from './CalendarView';
import s from './director.module.css';

const KINDS: { id: GoalKind; one: string; many: string }[] = [{ id: 'lf', one: 'long', many: 'long' }, { id: 'shorts', one: 'short', many: 'shorts' }];

// Month tabs with how close he is to the goal he set. Tap one to see its days.
export default function PostingPlan({ items, loading, updateItem, now }: Pick<ReturnType<typeof useContentItems>, 'items' | 'loading' | 'updateItem'> & { now: string }) {
  const [goals, setGoals] = useState<Goals>({});
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const current = useRef<HTMLButtonElement>(null);
  const thisMonth = now.slice(0, 7);
  const months = [-1, 0, 1, 2, 3, 4].map((n) => addMonths(thisMonth, n));

  useEffect(() => {
    fetch('/api/media/goals').then((r) => (r.ok ? r.json() : Promise.reject())).then(setGoals).catch(() => setErr('Your goals didn’t load. Refresh to try again.'));
    const b = current.current;
    if (b?.parentElement) b.parentElement.scrollLeft = b.offsetLeft - b.parentElement.offsetLeft;
  }, []);

  async function save(month: string, kind: GoalKind, raw: string) {
    const value = Number(raw);
    if (raw.trim() === '' || !Number.isInteger(value) || value < 0 || value === goalFor(goals, month)[kind]) return;
    const before = goals;
    setErr(''); setGoals({ ...goals, [`${month}:${kind}`]: value });
    const r = await fetch('/api/media/goals', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ month, kind, value }) }).catch(() => null);
    if (!r?.ok) { setGoals(before); setErr('That goal didn’t save. Please try again.'); }
  }

  // An old month he never set a goal for shows what went out, not a goal he missed.
  const hasGoal = (m: string) => m >= thisMonth || Object.keys(goals).some((k) => k.slice(0, 7) <= m);
  const row = (m: string) => {
    const have = monthCount(items, now, m), goal = goalFor(goals, m);
    return KINDS.map((k) => ({ ...k, have: have[k.id], goal: goal[k.id], left: Math.max(0, goal[k.id] - have[k.id]) }));
  };
  const left = open ? row(open).filter((k) => k.left > 0).map((k) => `${k.left} ${k.left === 1 ? k.one : k.many}`) : [];

  return (
    <section className={s.plan} aria-label="Posting plan">
      <div className={s.months}>
        {months.map((m) => {
          const rows = row(m);
          return (
            <button key={m} ref={m === thisMonth ? current : undefined} type="button" aria-expanded={open === m} data-hit={(hasGoal(m) && rows.every((k) => !k.left)) || undefined} onClick={() => setOpen(open === m ? null : m)}>
              <b>{monthName(m, 'short')}</b>
              {rows.map((k) => (
                <span key={k.id}>{k.have}{hasGoal(m) && `/${k.goal}`} {k.have === 1 && !hasGoal(m) ? k.one : k.many}{hasGoal(m) && <i><u style={{ width: `${k.goal ? Math.min(100, (k.have / k.goal) * 100) : 100}%` }} /></i>}</span>
              ))}
            </button>
          );
        })}
      </div>
      {err && <span className={s.err} role="alert">{err}</span>}
      {open && (
        <div className={s.days}>
          <div className={s.dayhead}>
            <h2>{monthName(open, 'long')}<span>{loading ? 'Loading…' : !hasGoal(open) ? 'Already over' : left.length ? `${left.join(' and ')} to go` : 'Goal hit'}</span></h2>
            <div className={s.goals}>Change goal
              {row(open).map((k) => (
                <label key={`${open}${k.id}${k.goal}`}>
                  <input type="number" inputMode="numeric" min={0} max={200} className={s.field} defaultValue={k.goal} onBlur={(e) => save(open, k.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />{k.many}
                </label>
              ))}
            </div>
          </div>
          <CalendarGrid key={open} items={items} loading={loading} updateItem={updateItem} month={open} />
        </div>
      )}
    </section>
  );
}
