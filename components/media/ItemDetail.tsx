'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useContentItems, type NewItem } from '@/lib/useContentItems';
import { useContentItemComments } from '@/lib/useContentItemComments';
import { finishedClipLink } from '@/lib/clipVideo';
import { placeOf, reviewQueue, sgNow } from '@/lib/director';
import CardActions from './CardActions';
import s from './director.module.css';
import { driveViewUrl, streamSrc, youtubeEmbed } from '@/lib/driveVideo';
import { CONTENT_ITEM_TYPE_LABELS, type ContentItem, type ContentItemType } from '@/lib/types';

// Client-only (ProseMirror needs the DOM), same code-split pattern as
// SkillDetail.tsx.
const MarkdownEditor = dynamic(() => import('@/components/skills/MarkdownEditor'), {
  ssr: false,
  loading: () => <div style={{ font: "500 12px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.4)', padding: '10px 0' }}>Loading editor…</div>,
});

const AUTOSAVE_DELAY_MS = 2000; // matches SkillDetail's autosave debounce

const labelStyle = {
  font: "700 10.5px 'Archivo', sans-serif", color: 'rgba(17,17,17,.5)',
  letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 8, display: 'block',
};
const fieldStyle = {
  width: '100%', padding: '9px 12px', border: '1px solid rgba(17,17,17,.1)',
  borderRadius: 6, background: '#fff', boxSizing: 'border-box' as const,
  fontFamily: "'Inter Tight', sans-serif", fontSize: 14, color: '#111', outline: 'none',
};

export default function ItemDetail({ id }: { id: string }) {
  const router = useRouter();
  const { items, loading, addItem, updateItem, deleteItem } = useContentItems();
  const item = items.find((i) => i.id === id) ?? null;
  const [deleting, setDeleting] = useState(false);

  if (loading) return <div style={{ padding: 40, font: "500 13px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.4)' }}>Loading…</div>;
  if (!item && deleting) return <div className={s.page}><span className={s.sm}>Deleting…</span></div>;
  if (!item) return <div style={{ padding: 40, font: "500 13px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.4)' }}>Item not found. <Link href="/media">Back to all videos</Link></div>;

  return <ItemDetailInner key={item.id} item={item} allItems={items} onUpdate={updateItem} onAdd={addItem} onDelete={async () => { setDeleting(true); const ok = await deleteItem(item.id); if (!ok) { setDeleting(false); alert('That didn’t delete. Please try again.'); } return ok; }} />;
}

function ItemDetailInner({ item, allItems, onUpdate, onAdd, onDelete }: {
  item: ContentItem;
  allItems: ContentItem[];
  onUpdate: (id: string, patch: Partial<ContentItem>) => Promise<ContentItem | null>;
  onAdd: (type: ContentItemType, name: string, extra?: NewItem) => Promise<ContentItem | null>;
  onDelete: () => Promise<boolean>;
}) {
  const router = useRouter();
  const [name, setName] = useState(item.name);
  const [bodyDraft, setBodyDraft] = useState(item.body_md);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { setBodyDraft(item.body_md); }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { comments, loading: commentsLoading, addComment, setResolved, deleteComment } = useContentItemComments(item.id);
  const [commentDraft, setCommentDraft] = useState('');
  // The moment in the video when he started typing, so a note still points at the right spot if it keeps playing.
  const [noteAt, setNoteAt] = useState<number | null>(null);
  const [postingComment, setPostingComment] = useState(false);

  function bodyChanged(text: string) {
    setBodyDraft(text);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      await onUpdate(item.id, { body_md: text });
      setSaveMsg('Saved.');
      setTimeout(() => setSaveMsg(null), 1500);
    }, AUTOSAVE_DELAY_MS);
  }

  async function saveField(patch: Partial<ContentItem>) {
    await onUpdate(item.id, patch);
  }

  async function submitComment() {
    const body = commentDraft.trim();
    if (!body || postingComment) return;
    setPostingComment(true);
    const ok = await addComment(body, noteAt);
    setPostingComment(false);
    if (ok) { setCommentDraft(''); setNoteAt(null); setNoting(false); }
  }

  // The clip itself wins. reference_video often holds a plain text note, which
  // used to hide the player on 20 of the 28 LTS cards.
  const clipLink = finishedClipLink(item);
  const videoLink = clipLink ?? (item.reference_video && /\/file\/d\//.test(item.reference_video) ? item.reference_video : null);

  const col = placeOf(item, sgNow()).col;
  const youtube = videoLink ? null : youtubeEmbed(item.posted_footage);
  const wide = !!youtube || item.type === 'lf' || item.type === 'vsl';
  // Fast review: one video after another, with keys.
  const reviewing = useSearchParams().get('review') === '1' && col === 'review';
  // On a phone the note box only shows while he writes, and the video shrinks so both fit above the keyboard.
  const [noting, setNoting] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (!reviewing) return;
    videoRef.current?.play().catch(() => {}); // a browser may refuse sound until he taps once
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest('input,textarea,select,button,a,video,[contenteditable=true]')) return;
      const v = videoRef.current;
      if (e.key === ' ' && v) { e.preventDefault(); if (v.paused) v.play().catch(() => {}); else v.pause(); }
      if (e.key.toLowerCase() === 'n') { e.preventDefault(); v?.pause(); noteRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reviewing]);
  function writeNote() {
    videoRef.current?.pause();
    flushSync(() => setNoting(true)); // iOS only opens the keyboard if the box is focused inside the tap
    noteRef.current?.focus();
  }
  const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;

  return (
    <div className={s.page} data-review={reviewing || undefined} data-noting={noting || undefined}>
      {reviewing ? (
        <div className={s.rtop}>
          <Link href="/media" className={s.crumb}>← Stop reviewing</Link>
          <div className={s.keys}><span><kbd>Space</kbd>Play</span><span><kbd>A</kbd>Approve</span><span><kbd>N</kbd>Write a note</span><span><kbd>S</kbd>Skip</span></div>
          <span className={s.goal}>{reviewQueue(allItems, sgNow()).length} left</span>
        </div>
      ) : <Link href="/media" className={s.crumb}>← All videos</Link>}

      <div className={s.paper}>
        <div className={s.title2}>
          <textarea
            className={s.name} aria-label="Title" rows={1} value={name} onChange={(e) => setName(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
            onBlur={() => { if (name.trim() && name !== item.name) saveField({ name: name.trim() }); }}
          />
        </div>

        {/* Video on the left, what to do and his notes on the right, so he can watch and type together. */}
        <div className={videoLink || youtube ? `${s.stage} ${s.split} ${wide ? s.splitWide : ''}` : s.solo}>
          {(videoLink || youtube) && (
            <div className={s.watch}>
              {youtube ? (
                <iframe src={youtube} title={item.name} allow="fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" style={{ width: '100%', aspectRatio: '16 / 9', border: 0, borderRadius: 12, background: '#111', display: 'block' }} />
              ) : (
                <>
                  <video ref={videoRef} src={`${streamSrc(videoLink!)}?small=1`} controls playsInline preload="metadata" className={`${s.vid} ${wide ? s.vidWide : ''}`} />
                  <a href={driveViewUrl(videoLink!)} target="_blank" rel="noopener noreferrer" className={s.crumb} style={{ display: 'inline-block', marginTop: 12 }}>Open in Google Drive</a>
                </>
              )}
            </div>
          )}
          <div className={s.side}>
            {!videoLink && item.raw_footage?.startsWith('https://') && (
              <a href={item.raw_footage} target="_blank" rel="noopener noreferrer" className={s.lkb}>{col === 'review' ? 'Watch it in Google Drive' : 'Open the video folder'}</a>
            )}
            <CardActions
              item={item} all={allItems} onUpdate={onUpdate} onAdd={onAdd} reviewing={reviewing} onDelete={onDelete} onNote={writeNote}
              openNotes={comments.filter((c) => !c.resolved).length} draftingNote={!!commentDraft.trim()}
            />
            <section aria-label="Notes" className={s.notes}>
              <div className={s.writer}>
              <label className={s.lab}>
                <span>Notes{noteAt != null && <span className={s.at}> at {clock(noteAt)}</span>}</span>
                <textarea
                  ref={noteRef} className={s.field} rows={3} value={commentDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submitComment(); }
                    if (e.key === 'Escape') e.currentTarget.blur();
                  }}
                  placeholder="Example: cut the pause here"
                  onChange={(e) => {
                    if (!commentDraft.trim() && videoRef.current) setNoteAt(Math.floor(videoRef.current.currentTime));
                    if (!e.target.value.trim()) setNoteAt(null);
                    setCommentDraft(e.target.value);
                  }}
                />
                {videoLink && <span className={s.sm}>The time in the video is added for you.</span>}
              </label>
              <div className={s.save}>
                <button type="button" className={s.b2} onClick={submitComment} disabled={postingComment || !commentDraft.trim()}>{postingComment ? 'Saving…' : 'Save note'}</button>
                {noting && <button type="button" className={`${s.lkb} ${s.noteb}`} onClick={() => { setNoting(false); setCommentDraft(''); setNoteAt(null); }}>Cancel</button>}
              </div>
              </div>
              <div>
                {commentsLoading ? <span className={s.sm}>Loading…</span> : comments.length === 0 ? <span className={`${s.sm} ${s.hint}`}>No notes yet.</span> : comments.map((c) => (
                  <div key={c.id} className={`${s.note} ${c.resolved ? s.fixed : ''}`}>
                    <div>
                      {c.video_timestamp_seconds != null && (
                        <button type="button" className={s.stamp} onClick={() => { if (videoRef.current) videoRef.current.currentTime = c.video_timestamp_seconds!; }}>{clock(c.video_timestamp_seconds)}</button>
                      )}
                      <span className={s.sm}>{c.author}</span>
                      <span style={{ flex: 1 }} />
                      <button type="button" onClick={() => setResolved(c.id, !c.resolved)}>{c.resolved ? 'Reopen' : 'Mark fixed'}</button>
                      <button type="button" onClick={() => deleteComment(c.id)}>Delete</button>
                    </div>
                    <p>{c.body}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {!reviewing && <div className={s.script}>
          <h2>Script{saveMsg && <span className={s.sm}>{saveMsg}</span>}</h2>
            <div>
              <div style={{ border: '1px solid rgba(17,17,17,.1)', borderRadius: 8, background: '#fff', padding: '4px 12px' }}>
                <MarkdownEditor value={bodyDraft} onChange={bodyChanged} breaks />
              </div>
            </div>

            <details style={{ marginTop: 18 }}>
              <summary style={{ font: "700 13px 'Inter Tight', sans-serif", cursor: 'pointer', padding: '8px 0 14px' }}>More details</summary>
            <div style={{ display: 'flex', gap: 16, marginBottom: 20, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 220px' }}>
                <label style={labelStyle}>Raw Footage {item.type === 'lf' ? '(Drive project folder)' : item.type === 'lts' ? '(this clip’s file)' : ''}</label>
                <input defaultValue={item.raw_footage ?? ''} onBlur={(e) => saveField({ raw_footage: e.target.value || null })} placeholder="https://…" style={fieldStyle} />
              </div>
              <div style={{ flex: '1 1 220px' }}>
                <label style={labelStyle}>Finished video (Drive link)</label>
                <input defaultValue={item.finished_video ?? ''} onBlur={(e) => saveField({ finished_video: e.target.value || null })} placeholder="https://drive.google.com/file/d/…" style={fieldStyle} />
              </div>
              <div style={{ flex: '1 1 220px' }}>
                <label style={labelStyle}>Posted link</label>
                <input defaultValue={item.posted_footage ?? ''} onBlur={(e) => saveField({ posted_footage: e.target.value || null })} placeholder="https://…" style={fieldStyle} />
              </div>
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={labelStyle}>Reference Video</label>
              <input defaultValue={item.reference_video ?? ''} onBlur={(e) => saveField({ reference_video: e.target.value || null })} placeholder="https://drive.google.com/file/d/…" style={fieldStyle} />
            </div>

            {item.type === 'lf' && (
              <div style={{ marginBottom: 20 }}>
                <label style={labelStyle}>Asset Link</label>
                <input defaultValue={item.asset_link ?? ''} onBlur={(e) => saveField({ asset_link: e.target.value || null })} placeholder="https://…" style={fieldStyle} />
              </div>
            )}

            {item.type !== 'other' && <Link href={`/media/templates/${item.type}`} style={{ font: "600 12px 'Inter Tight', sans-serif", color: '#024ADD', display: 'block' }}>Edit the {CONTENT_ITEM_TYPE_LABELS[item.type]} template</Link>}
            <button
              onClick={async () => { if (confirm(`Delete "${item.name}"? This can't be undone.`) && await onDelete()) router.push('/media'); }}
              style={{ font: "600 13px 'Inter Tight', sans-serif", color: '#c0392b', background: 'transparent', border: '1px solid rgba(192,57,43,.3)', borderRadius: 7, padding: '10px 18px', cursor: 'pointer', marginTop: 12 }}
            >Delete</button>
            </details>
        </div>}
      </div>
    </div>
  );
}
