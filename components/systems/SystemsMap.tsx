'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEPTS, KINDS, STATES, filterStages, type SystemItem, type SystemStage } from '@/lib/systemsMap';

// /systems: every stage of the customer journey and every system behind it,
// with a direct link to go in and fix it. Editable inline (8 Dec 2026).

// Swap two rows' order so reordering never needs fractional sort values.
async function swap(kind: 'items' | 'stages', a: { id: string; sort_order: number }, b?: { id: string; sort_order: number }) {
  if (!b) return;
  const ao = a.sort_order, bo = b.sort_order === ao ? ao + 1 : b.sort_order;
  await call(`/api/systems/${kind}/${a.id}`, 'PATCH', { sort_order: bo });
  await call(`/api/systems/${kind}/${b.id}`, 'PATCH', { sort_order: ao });
}

// Local, instant update of the page; the server write follows and a reload syncs.
type Mutate = (fn: (s: SystemStage[]) => SystemStage[]) => void;
const MutateCtx = createContext<Mutate>(() => {});

// Swap two neighbours in a list, keeping each row's own sort_order slot.
function swapIn<T extends { id: string; sort_order: number }>(list: T[], aId: string, bId: string): T[] {
  const ai = list.findIndex((x) => x.id === aId), bi = list.findIndex((x) => x.id === bId);
  if (ai < 0 || bi < 0) return list;
  const out = [...list];
  out[ai] = { ...list[bi], sort_order: list[ai].sort_order };
  out[bi] = { ...list[ai], sort_order: list[bi].sort_order };
  return out;
}

// Runs a write; on failure tells the user and reloads the real state.
async function write(fn: () => Promise<unknown>, onChanged: () => void) {
  try { await fn(); } catch (e) { alert(`Couldn't save: ${(e as Error).message}`); }
  onChanged();
}

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data as { error?: string } | null)?.error || `Failed (${res.status})`);
  return data;
}

type ItemDraft = { name: string; kind: string; state: string; url: string; url_label: string; note: string; issue: string };
const itemDraft = (i?: SystemItem): ItemDraft => ({
  name: i?.name ?? '', kind: i?.kind ?? 'Auto', state: i?.state ?? 'Active', url: i?.url ?? '',
  url_label: i?.url_label ?? '', note: i?.note ?? '', issue: i?.issue ?? '',
});

function ItemForm({ initial, onSave, onCancel }: {
  initial: ItemDraft; onSave: (d: ItemDraft) => Promise<void>; onCancel: () => void;
}) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof ItemDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value });
  const save = async () => {
    setBusy(true); setErr(null);
    try { await onSave(d); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="sys-form">
      <div className="sys-form-grid">
        <label className="sys-f wide">Name<input value={d.name} onChange={set('name')} placeholder="e.g. Reminder Sequence (Advisory Call)" autoFocus /></label>
        <label className="sys-f">Type<select value={d.kind} onChange={set('kind')}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
        <label className="sys-f">Status<select value={d.state} onChange={set('state')}>{STATES.map((k) => <option key={k}>{k}</option>)}</select></label>
        <label className="sys-f wide">Link<input value={d.url} onChange={set('url')} placeholder="https://… (GHL workflow, Doc, payment link)" /></label>
        <label className="sys-f">Link text<input value={d.url_label} onChange={set('url_label')} placeholder="Open in GHL" /></label>
        <label className="sys-f full">What it does<textarea rows={2} value={d.note} onChange={set('note')} /></label>
        <label className="sys-f full">Issue (leave empty if none)<textarea rows={2} value={d.issue} onChange={set('issue')} /></label>
      </div>
      <div className="sys-form-actions">
        {err && <span className="sys-err">{err}</span>}
        <button className="sys-btn" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="sys-btn primary" onClick={save} disabled={busy || !d.name.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}

function ItemRow({ item, prev, next, onChanged }: { item: SystemItem; prev?: SystemItem; next?: SystemItem; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const mutate = useContext(MutateCtx);
  if (editing) {
    return (
      <ItemForm initial={itemDraft(item)} onCancel={() => setEditing(false)}
        onSave={async (d) => { await call(`/api/systems/items/${item.id}`, 'PATCH', { ...d, updated_at: item.updated_at }); setEditing(false); onChanged(); }} />
    );
  }
  const move = (dir: -1 | 1) => {
    const other = dir < 0 ? prev : next; if (!other) return;
    mutate((all) => all.map((s) => (s.id === item.stage_id ? { ...s, items: swapIn(s.items, item.id, other.id) } : s)));
    write(() => swap('items', item, other), onChanged);
  };
  const remove = () => {
    if (!confirm(`Remove "${item.name}" from the map? It's archived, not deleted.`)) return;
    mutate((all) => all.map((s) => ({ ...s, items: s.items.filter((i) => i.id !== item.id) })));
    write(() => call(`/api/systems/items/${item.id}`, 'DELETE'), onChanged);
  };
  return (
    <div className="sys-row">
      <div className="sys-main">
        <div className="sys-name">{item.name}</div>
        {item.note && <div className="sys-note">{item.note}</div>}
        {item.issue && <div className="sys-issue">{item.issue}</div>}
      </div>
      <div className="sys-cell"><span className="sys-kind">{item.kind}</span></div>
      <div className="sys-cell"><span className={`sys-state s-${item.state.replace(' ', '-').toLowerCase()}`}>{item.state}</span></div>
      <div className="sys-cell">
        {item.url ? <a className="sys-link" href={item.url} target="_blank" rel="noopener noreferrer">{item.url_label || 'Open'} <span aria-hidden>↗</span></a>
          : <span className="sys-muted">{item.url_label || ''}</span>}
      </div>
      <div className="sys-tools">
        <button title="Move up" disabled={!prev} onClick={() => move(-1)}>↑</button>
        <button title="Move down" disabled={!next} onClick={() => move(1)}>↓</button>
        <button title="Edit" onClick={() => setEditing(true)}>Edit</button>
        <button title="Remove" className="danger" onClick={remove}>×</button>
      </div>
    </div>
  );
}

function StageCard({ stage, index, prev, next, onChanged, searching }: {
  stage: SystemStage; index: number; prev?: SystemStage; next?: SystemStage; onChanged: () => void; searching: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [d, setD] = useState({ name: stage.name, dept: stage.dept, description: stage.description ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const issues = stage.items.filter((i) => i.issue).length;
  const mutate = useContext(MutateCtx);

  const saveStage = async () => {
    setErr(null);
    try { await call(`/api/systems/stages/${stage.id}`, 'PATCH', { ...d, updated_at: stage.updated_at }); setEditing(false); onChanged(); }
    catch (e) { setErr((e as Error).message); }
  };
  const move = (dir: -1 | 1) => {
    const other = dir < 0 ? prev : next; if (!other) return;
    mutate((all) => swapIn(all, stage.id, other.id));
    write(() => swap('stages', stage, other), onChanged);
  };
  const remove = () => {
    if (!confirm(`Remove the whole "${stage.name}" stage and its ${stage.items.length} systems from the map? They're archived, not deleted.`)) return;
    mutate((all) => all.filter((s) => s.id !== stage.id));
    write(() => call(`/api/systems/stages/${stage.id}`, 'DELETE'), onChanged);
  };

  return (
    <section className="sys-stage" id={`stage-${stage.id}`}>
      <header className="sys-stage-head">
        <span className="sys-num">{String(index + 1).padStart(2, '0')}</span>
        {editing ? (
          <div className="sys-stage-edit">
            <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus />
            <select value={d.dept} onChange={(e) => setD({ ...d, dept: e.target.value })}>{DEPTS.map((x) => <option key={x}>{x}</option>)}</select>
            <input className="wide" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder="What happens in this stage" />
            <button className="sys-btn" onClick={() => setEditing(false)}>Cancel</button>
            <button className="sys-btn primary" onClick={saveStage} disabled={!d.name.trim()}>Save</button>
            {err && <span className="sys-err">{err}</span>}
          </div>
        ) : (
          <>
            <div className="sys-stage-title">
              <h2>{stage.name}</h2>
              {stage.description && <p>{stage.description}</p>}
            </div>
            <div className="sys-stage-meta">
              {issues > 0 && <span className="sys-badge-issue">{issues} issue{issues > 1 ? 's' : ''}</span>}
              <span className={`sys-dept d-${stage.dept.toLowerCase()}`}>{stage.dept}</span>
              {!searching && (
                <div className="sys-tools">
                  <button title="Move up" disabled={!prev} onClick={() => move(-1)}>↑</button>
                  <button title="Move down" disabled={!next} onClick={() => move(1)}>↓</button>
                  <button onClick={() => { setD({ name: stage.name, dept: stage.dept, description: stage.description ?? '' }); setEditing(true); }}>Edit</button>
                  <button className="danger" title="Remove stage" onClick={remove}>×</button>
                </div>
              )}
            </div>
          </>
        )}
      </header>

      {stage.items.length > 0 && (
        <div className="sys-cols"><span>System</span><span>Type</span><span>Status</span><span>Fix it here</span><span /></div>
      )}
      {stage.items.map((it, i) => (
        <ItemRow key={it.id} item={it} prev={stage.items[i - 1]} next={stage.items[i + 1]} onChanged={onChanged} />
      ))}
      {adding ? (
        <ItemForm initial={itemDraft()} onCancel={() => setAdding(false)}
          onSave={async (dr) => { await call('/api/systems/items', 'POST', { ...dr, stage_id: stage.id }); setAdding(false); onChanged(); }} />
      ) : !searching && (
        <button className="sys-add-item" onClick={() => setAdding(true)}>+ Add system</button>
      )}
    </section>
  );
}

// The last copy seen in this tab. Shown straight away on return, then refreshed.
let lastStages: SystemStage[] | null = null;

export default function SystemsMap() {
  const [stages, setStages] = useState<SystemStage[] | null>(lastStages);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [addingStage, setAddingStage] = useState(false);
  const [newStage, setNewStage] = useState({ name: '', dept: 'Ops', description: '' });

  const load = useCallback(async () => {
    try { setStages(await call('/api/systems', 'GET')); setError(null); }
    catch (e) { setError((e as Error).message); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional, same load-effect pattern as lib/useReflections.ts
  useEffect(() => { load(); }, [load]);

  useEffect(() => { if (stages) lastStages = stages; }, [stages]);

  const mutate = useCallback<Mutate>((fn) => setStages((cur) => (cur ? fn(cur) : cur)), []);
  const shown = useMemo(() => filterStages(stages ?? [], q), [stages, q]);
  const issues = useMemo(() => (stages ?? []).flatMap((s) => s.items.filter((i) => i.issue).map((i) => ({ s, i }))), [stages]);
  const total = (stages ?? []).reduce((n, s) => n + s.items.length, 0);
  const searching = q.trim().length > 0;

  const addStage = async () => {
    await call('/api/systems/stages', 'POST', newStage);
    setAddingStage(false); setNewStage({ name: '', dept: 'Ops', description: '' }); load();
  };

  return (
    <MutateCtx.Provider value={mutate}>
    <div className="sys-page">
      <div className="sys-hero">
        <div className="sys-eyebrow">AC Licensing</div>
        <h1>Systems</h1>
        <p>Every system behind each stage of the journey. Find it, then click straight in to fix it.</p>
        {stages && <div className="sys-stats"><span><b>{stages.length}</b> stages</span><span><b>{total}</b> systems</span><span className={issues.length ? 'warn' : ''}><b>{issues.length}</b> issues</span></div>}
        <div className="sys-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder='Search, e.g. "reminder", "value sequence", "S$895", "agreement"' />
          {q && <button onClick={() => setQ('')} aria-label="Clear">×</button>}
        </div>
      </div>

      {error && <div className="sys-error-box">Couldn&apos;t load the systems map ({error}).</div>}
      {!stages && !error && <div className="sys-muted" style={{ padding: 24 }}>Loading…</div>}

      {stages && !searching && issues.length > 0 && (
        <div className="sys-issues">
          <div className="sys-issues-head">Needs fixing</div>
          <ol>
            {issues.map(({ s, i }) => (
              <li key={i.id}><a href={`#stage-${s.id}`}><span>{s.name}</span><div><b>{i.name}</b><em>{i.issue}</em></div></a></li>
            ))}
          </ol>
        </div>
      )}

      {stages && searching && shown.length === 0 && <div className="sys-empty">Nothing matches &ldquo;{q}&rdquo;.</div>}

      {shown.map((s) => {
        const idx = (stages ?? []).findIndex((x) => x.id === s.id);
        return <StageCard key={s.id} stage={s} index={idx} prev={(stages ?? [])[idx - 1]} next={(stages ?? [])[idx + 1]} onChanged={load} searching={searching} />;
      })}

      {stages && !searching && (addingStage ? (
        <div className="sys-stage sys-new-stage">
          <div className="sys-stage-edit">
            <input value={newStage.name} onChange={(e) => setNewStage({ ...newStage, name: e.target.value })} placeholder="Stage name, e.g. Referral" autoFocus />
            <select value={newStage.dept} onChange={(e) => setNewStage({ ...newStage, dept: e.target.value })}>{DEPTS.map((x) => <option key={x}>{x}</option>)}</select>
            <input className="wide" value={newStage.description} onChange={(e) => setNewStage({ ...newStage, description: e.target.value })} placeholder="What happens in this stage" />
            <button className="sys-btn" onClick={() => setAddingStage(false)}>Cancel</button>
            <button className="sys-btn primary" onClick={addStage} disabled={!newStage.name.trim()}>Add stage</button>
          </div>
        </div>
      ) : (
        <button className="sys-add-stage" onClick={() => setAddingStage(true)}>+ Add stage</button>
      ))}
    </div>
    </MutateCtx.Provider>
  );
}
