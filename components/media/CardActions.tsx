'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  COLUMNS, MOVE_TO, approvePatch, isPosted, movePatch, nextFreeDate, niceDate, nextToReview, placeOf, reviewQueue, sgNow, splitName, type ColumnId,
} from '@/lib/director';
import { cannotPostReason, finishedClipLink } from '@/lib/clipVideo';
import { driveFileId } from '@/lib/driveVideo';
import { DEFAULT_POST_TIME, formatTimeOfDay, type ContentItem, type ContentItemType } from '@/lib/types';
import type { NewItem } from '@/lib/useContentItems';
import s from './director.module.css';

type Update = (id: string, patch: Partial<ContentItem>) => Promise<ContentItem | null>;
interface Props {
  item: ContentItem; all: ContentItem[]; onUpdate: Update; openNotes: number; draftingNote: boolean; reviewing?: boolean;
  onDelete: () => Promise<boolean>; onNote: () => void;
  onAdd: (type: ContentItemType, name: string, extra?: NewItem) => Promise<ContentItem | null>;
}

// Checks the app can really open the video before the card moves on.
async function videoProblem(link: string): Promise<string | null> {
  const id = driveFileId(link);
  if (!id) return 'Paste the Drive link to the video itself, not a folder.';
  const r = await fetch(`/api/media/${id}/stream`, { headers: { Range: 'bytes=0-99' } }).catch(() => null);
  if (r) await r.body?.cancel();
  if (!r?.ok) return 'Media can’t open that video yet. Ask Jarvis to give the app access, then try again.';
  return r.headers.get('content-type')?.startsWith('video/') ? null : 'That link isn’t a video.';
}

// The last video he dealt with in fast review, so a wrong key can be undone from the next one.
interface Done { id: string; code: string; what: string; undo?: Partial<ContentItem> }
let lastDone: Done | null = null;
function rememberDone(d: Done | null) { lastDone = d; }

// The one or two things this card needs next. Everything else sits under More details.
export default function CardActions({ item, all, onUpdate, openNotes, draftingNote, reviewing, onAdd, onDelete, onNote }: Props) {
  const router = useRouter();
  const now = sgNow();
  const today = now.slice(0, 10);
  const place = placeOf(item, now);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; undo?: Partial<ContentItem> } | null>(null);

  async function run(patch: Partial<ContentItem>, done: string, undoable = true): Promise<ContentItem | null> {
    const undo: Partial<ContentItem> = { stage: item.stage, status: item.status, agent_note: item.agent_note };
    setBusy(true); setMsg(null);
    const saved = await onUpdate(item.id, patch);
    setBusy(false);
    setMsg(saved ? { text: done, undo: undoable ? undo : undefined } : { text: item.stage === 'Scheduled' ? 'That didn’t work, so nothing changed. If this was booked, it still is.' : 'That didn’t save. Please try again.', bad: true });
    return saved;
  }
  async function move(to: ColumnId) {
    const p = movePatch(item, to);
    if ('problem' in p) return setMsg({ text: p.problem, bad: true });
    await run(p, `Moved to ${COLUMNS.find((c) => c.id === to)!.label}.`);
  }
  // The next one in line, worked out before this card leaves it.
  const upNext = reviewing ? nextToReview(reviewQueue(all, now), item.id) : null;
  function forward(what?: string, undoable = true) {
    rememberDone(what ? { id: item.id, code: splitName(item).code, what, undo: undoable ? { stage: item.stage, status: item.status, agent_note: item.agent_note } : undefined } : null);
    router.push(upNext ? `/media/item/${upNext.id}?review=1` : '/media');
  }
  async function approve() {
    const next = all.find((i) => i.id !== item.id && i.type === item.type && placeOf(i, now).col === 'review');
    const saved = await run(approvePatch(item, today), 'Approved.');
    if (saved && reviewing) forward('approved');
    else if (saved && item.type !== 'lf' && next) router.push(`/media/item/${next.id}`);
  }

  async function remove() {
    if (!confirm(`Delete "${item.name}"?\n\nIt comes off the board for good. The video stays in Google Drive.`)) return;
    setBusy(true); setMsg(null);
    const gone = await onDelete();
    setBusy(false);
    if (!gone) return;
    if (reviewing) forward('deleted', false); else router.push('/media');
  }

  const canApprove = !!reviewing && !busy && openNotes === 0 && !draftingNote;
  useEffect(() => {
    if (!reviewing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) return;
      const k = e.key.toLowerCase();
      if (k === 'a' && canApprove) approve();
      if (k === 's' && !busy && !draftingNote) forward();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const left = all.filter((i) => i.id !== item.id && i.type === item.type && placeOf(i, now).col === 'review').length;
  const col = place.col;
  const moves = MOVE_TO.filter((c) => c !== col && !(item.type === 'lts' && (c === 'script' || c === 'film')) && !(c === 'cap' && !isPosted(item.type)));

  return (
    <div className={s.act}>
      <div className={s.state}><b>{COLUMNS.find((c) => c.id === col)!.label}</b> <span className={place.bad ? s.err : s.sm}>{place.line}</span></div>

      {col === 'script' && <div><button type="button" className={s.b1} disabled={busy} onClick={() => move('film')}>Script done, move to Filming</button></div>}

      {col === 'film' && <Footage item={item} busy={busy} onSend={(where) => run({ raw_footage: where, stage: 'Post Production', status: 'not started', agent_note: null }, 'Sent to the agent.')} />}

      {col === 'ready' && <span className={s.sm}>Tell Jarvis &ldquo;start&rdquo; in chat to get it edited.</span>}

      {(col === 'film' || col === 'ready' || col === 'edit') && <EditedMyself item={item} busy={busy} onSave={run} today={today} />}

      {col === 'review' && (openNotes > 0 || draftingNote ? (
        <>
          <span>{openNotes > 0 ? `${openNotes} ${openNotes === 1 ? 'note' : 'notes'} to fix.` : 'Finish your note below, then add it.'} Approve comes back when there are no open notes.</span>
          {openNotes > 0 && <div className={s.row}><button type="button" className={s.b1} disabled={busy || draftingNote} onClick={() => run({ status: 'In Progress', agent_note: 'Fixing your notes' }, 'Notes sent. It’s back in Agent editing.').then((r) => { if (r && reviewing) forward('sent back with your notes'); })}>Send notes to agent</button>
            <button type="button" className={`${s.b2} ${s.noteb}`} disabled={busy} onClick={onNote}>Add note</button>
            {reviewing && <button type="button" className={s.b2} disabled={busy || draftingNote} onClick={() => forward()}>Skip</button>}
            <button type="button" className={`${s.b2} ${s.del}`} disabled={busy} onClick={remove}>Delete</button>
          </div>}
        </>
      ) : (
        <>
          <div className={s.row}>
            <button type="button" className={s.b1} disabled={busy} onClick={approve}>Approve</button>
            <button type="button" className={`${s.b2} ${s.noteb}`} disabled={busy} onClick={onNote}>Add note</button>
            {reviewing && <button type="button" className={s.b2} disabled={busy} onClick={() => forward()}>Skip</button>}
            <button type="button" className={`${s.b2} ${s.del}`} disabled={busy} onClick={remove}>Delete</button>
          </div>
          <span className={`${s.sm} ${s.hint}`}>{!reviewing && left > 0 ? `${left} more to review. ` : ''}Approve never posts anything.</span>
        </>
      ))}

      {(col === 'cap' || col === 'sched') && item.type !== 'lf' && <PostPanel key={item.id} item={item} all={all} now={now} busy={busy} onUpdate={onUpdate} onSave={run} />}
      {item.type === 'lf' && (col === 'cap' || col === 'sched') && <LongVideoLive item={item} today={today} busy={busy} onSave={run} />}
      {(col === 'posted' || col === 'arch') && <PostedLink item={item} busy={busy} onSave={run} />}

      {item.type === 'lf' && ['cap', 'sched', 'posted', 'arch'].includes(col) && <MakeShorts item={item} all={all} onAdd={onAdd} />}

      {!reviewing && moves.length > 0 && !['posted', 'arch'].includes(col) && !(item.stage === 'Scheduled' && place.line.startsWith('Booked')) && (
        <label className={s.foot}><span className={s.sm}>Move it to</span>
          <select className={s.field} value="" disabled={busy} onChange={(e) => move(e.target.value as ColumnId)}>
            <option value="" disabled>Choose</option>
            {moves.map((m) => <option key={m} value={m}>{COLUMNS.find((c) => c.id === m)!.label}</option>)}
          </select>
        </label>
      )}
      {reviewing && lastDone && lastDone.id !== item.id && (
        <div className={s.sm} role="status">{lastDone.code} {lastDone.what}.{' '}
          {lastDone.undo && <button type="button" className={s.lkb} disabled={busy} onClick={async () => { const d = lastDone!; if (await onUpdate(d.id, d.undo!)) { rememberDone(null); router.push(`/media/item/${d.id}?review=1`); } }}>Undo</button>}
        </div>
      )}
      {msg && (
        <div role="status" className={msg.bad ? s.err : undefined}>{msg.text}{' '}
          {msg.undo && <button type="button" className={s.lkb} disabled={busy} onClick={() => run(msg.undo!, 'Undone.', false)}>Undo</button>}
        </div>
      )}
    </div>
  );
}

type Save = (patch: Partial<ContentItem>, done: string, undoable?: boolean) => Promise<ContentItem | null>;

function Footage({ item, busy, onSend }: { item: ContentItem; busy: boolean; onSend: (where: string) => void }) {
  const [where, setWhere] = useState(item.raw_footage ?? '');
  const [err, setErr] = useState('');
  return (
    <>
      <label className={s.lab}>Storage Location
        <input className={s.field} value={where} onChange={(e) => setWhere(e.target.value)} placeholder="Send Drive link or file location" />
        <span className={s.sm}>On the Mac mini: click the file, press Option + Command + C, then paste. On your MacBook: put it in Drive first.</span>
      </label>
      {err && <span className={s.err} role="alert">{err}</span>}
      <div><button type="button" className={s.b1} disabled={busy || !where.trim()} onClick={() => {
        if (!/^(https:\/\/drive\.google\.com\/|\/)/.test(where.trim())) return setErr('Paste a Google Drive link, or a file location from the Mac mini.');
        setErr(''); onSend(where.trim());
      }}>Send to agent</button></div>
    </>
  );
}

function EditedMyself({ item, busy, onSave, today }: { item: ContentItem; busy: boolean; onSave: Save; today: string }) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState(item.finished_video ?? '');
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);
  if (!open) return <div><button type="button" className={s.b2} onClick={() => setOpen(true)}>I&rsquo;ve edited this</button></div>;
  return (
    <>
      <label className={s.lab}>Drive link to your finished video
        <input className={s.field} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/file/d/…" />
      </label>
      {err && <span className={s.err} role="alert">{err}</span>}
      <div><button type="button" className={s.b1} disabled={busy || checking || !link.trim()} onClick={async () => {
        setErr(''); setChecking(true);
        const problem = await videoProblem(link.trim());
        setChecking(false);
        if (problem) return setErr(problem);
        await onSave({
          ...(isPosted(item.type) ? { stage: 'Post Production', status: 'Complete' } : approvePatch(item, today)),
          finished_video: link.trim(), agent_note: 'Edited by you',
        }, isPosted(item.type) ? 'Moved to Captions.' : 'Ready to use.');
      }}>{checking ? 'Checking the video…' : 'Use this video'}</button></div>
    </>
  );
}

// Everything that would go out, in one place, and the only button that books a post.
function PostPanel({ item, all, now, busy, onUpdate, onSave }: { item: ContentItem; all: ContentItem[]; now: string; busy: boolean; onUpdate: Update; onSave: Save }) {
  const booked = item.stage === 'Scheduled' && item.zernio_post_ids.some((r) => r.status === 'scheduled');
  const future = (d: string | null) => !!d && d >= now.slice(0, 10);
  const [text, setText] = useState(item.caption ?? '');
  const [date, setDate] = useState(future(item.post_date) ? item.post_date! : nextFreeDate(all, now.slice(0, 10), item.id));
  const [time, setTime] = useState((item.post_time ?? DEFAULT_POST_TIME).slice(0, 5));
  const [saved, setSaved] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef<string | null>(null);

  // Saves the words as he types. Only the words: the date is saved with his yes.
  function save(t: string) {
    if (timer.current) clearTimeout(timer.current);
    waiting.current = null;
    onUpdate(item.id, { caption: t.trim() || null }).then((r) => setSaved(r ? 'Saved.' : 'That didn’t save.'));
  }
  function typed(t: string) {
    setText(t); setSaved('');
    waiting.current = t;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save(t), 1200);
  }
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (waiting.current !== null) onUpdate(item.id, { caption: waiting.current.trim() || null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (booked) {
    return (
      <>
        <span>Goes to Instagram and Facebook on <b>{niceDate(item.post_date!)} at {formatTimeOfDay(item.post_time ?? DEFAULT_POST_TIME)}</b>.</span>
        <div className={s.form} style={{ whiteSpace: 'pre-wrap' }}>{item.caption}</div>
        <div><button type="button" className={s.b2} disabled={busy} onClick={() => onSave({ stage: 'Post Production', status: 'Complete', post_date: null }, 'Taken off the calendar. It won’t go out.', false)}>Take it off the calendar</button></div>
        <span className={s.sm}>To change the words or date, take it off first.</span>
      </>
    );
  }

  const failed = item.stage === 'Scheduled' ? item.zernio_post_ids.filter((r) => r.status !== 'scheduled') : [];
  const late = `${date}T${time}` <= sgNow();
  const problem = cannotPostReason(item) ?? (!text.trim() ? 'Write the post text first.' : !date || !time ? 'Pick a date and time.' : late ? 'That date and time has passed. Pick a later one.' : null);
  const clash = all.filter((i) => i.id !== item.id && i.post_date === date && (i.type === 'sf' || i.type === 'lts'));
  return (
    <>
      {failed.map((r, n) => <span key={n} className={s.err}>{r.platform} didn&rsquo;t get booked: {r.error ?? 'no reason given'}</span>)}
      <label className={s.lab}>Post text
        <textarea className={s.field} rows={6} value={text} onChange={(e) => typed(e.target.value)} onBlur={() => { if (waiting.current !== null) save(text); }} />
        <span className={s.sm}>{saved || 'Saves as you type.'}</span>
      </label>
      <div className={s.row}>
        <label className={s.lab}>Date<input type="date" className={s.field} min={now.slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className={s.lab}>Time (Singapore)<input type="time" className={s.field} value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>
      {clash.length > 0 && <span className={s.sm}>Also on that day: {clash.map((c) => splitName(c).code || c.name).join(', ')}</span>}
      {problem ? <span className={s.sm}>{problem}</span> : <span>This video and text go to Instagram and Facebook.</span>}
      <div>
        <button type="button" className={s.b1} disabled={busy || !!problem} onClick={async () => {
          if (timer.current) clearTimeout(timer.current);
          waiting.current = null;
          // A failed booking leaves the card in Scheduled, so step it back first or a second yes would not retry.
          if (item.stage === 'Scheduled' && !(await onUpdate(item.id, { stage: 'Post Production', status: 'Complete' }))) return;
          await onSave({ stage: 'Scheduled', status: 'Complete', platforms: ['Instagram', 'Facebook'], caption: text.trim(), post_date: date, post_time: time }, 'Saved. The line above says if it’s booked.', false);
        }}>{busy ? 'Booking it, up to a minute…' : date && !late ? `Yes, post it on ${niceDate(date)}` : 'Yes, post it'}</button>
      </div>
    </>
  );
}

function LongVideoLive({ item, today, busy, onSave }: { item: ContentItem; today: string; busy: boolean; onSave: Save }) {
  const [link, setLink] = useState('');
  const [date, setDate] = useState(today);
  const ok = /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(link.trim());
  return (
    <>
      <span className={s.sm}>Media can&rsquo;t upload to YouTube yet. Once this video is live there, paste its link.</span>
      <label className={s.lab}>YouTube link<input className={s.field} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" /></label>
      <label className={s.lab}>Date it went live<input type="date" className={s.field} max={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <div><button type="button" className={s.b1} disabled={busy || !ok || !date} onClick={() => onSave({ stage: 'Completed', status: 'Complete', posted_footage: link.trim(), post_date: date }, `${splitName(item).code} is marked as posted.`, false)}>It&rsquo;s live</button></div>
    </>
  );
}

function PostedLink({ item, busy, onSave }: { item: ContentItem; busy: boolean; onSave: Save }) {
  const [link, setLink] = useState('');
  if (item.posted_footage) return <a href={item.posted_footage} target="_blank" rel="noopener noreferrer" className={s.lkb}>Open the post</a>;
  if (!isPosted(item.type)) {
    const file = finishedClipLink(item);
    return file ? <a href={file} target="_blank" rel="noopener noreferrer" className={s.lkb}>Open the finished video</a> : null;
  }
  return (
    <>
      <label className={s.lab}>Link to the live post<input className={s.field} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" /></label>
      <div><button type="button" className={s.b2} disabled={busy || !/^https:\/\//.test(link.trim())} onClick={() => onSave({ posted_footage: link.trim() }, 'Link saved.', false)}>Save link</button></div>
    </>
  );
}

function MakeShorts({ item, all, onAdd }: { item: ContentItem; all: ContentItem[]; onAdd: Props['onAdd'] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const clips = all.filter((c) => c.type === 'lts' && c.source_item_id === item.id);
  const { code } = splitName(item);
  const asked = clips.some((c) => c.stage === 'Draft Clips' && c.status === 'not started');
  return (
    <div className={s.row} style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
      <span>{asked ? 'Waiting for the agent to find the best parts.' : 'Make shorts from this?'}</span>
      {!asked && <button type="button" className={s.b2} disabled={busy} onClick={async () => {
        setBusy(true); setErr(false);
        const made = await onAdd('lts', `Shorts from ${code || item.name}`, { source_item_id: item.id, stage: 'Draft Clips', status: 'not started', unnumbered: true });
        setBusy(false); setErr(!made);
      }}>Make shorts</button>}
      {clips.length > 0 && <button type="button" className={s.lkb} onClick={() => router.push(`/media/shorts/${item.id}`)}>See its {clips.length} {clips.length === 1 ? 'short' : 'shorts'}</button>}
      {err && <span className={s.err}>That didn&rsquo;t save. Please try again.</span>}
    </div>
  );
}
