'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useContentItems, type NewItem } from '@/lib/useContentItems';
import { useContentItemComments } from '@/lib/useContentItemComments';
import { finishedClipLink } from '@/lib/clipVideo';
import { placeOf, sgNow } from '@/lib/director';
import CardActions from './CardActions';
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

  if (loading) return <div style={{ padding: 40, font: "500 13px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.4)' }}>Loading…</div>;
  if (!item) return <div style={{ padding: 40, font: "500 13px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.4)' }}>Item not found. <Link href="/media">Back to all videos</Link></div>;

  return <ItemDetailInner key={item.id} item={item} allItems={items} onUpdate={updateItem} onAdd={addItem} onDelete={async () => { await deleteItem(item.id); router.push('/media'); }} />;
}

function ItemDetailInner({ item, allItems, onUpdate, onAdd, onDelete }: {
  item: ContentItem;
  allItems: ContentItem[];
  onUpdate: (id: string, patch: Partial<ContentItem>) => Promise<ContentItem | null>;
  onAdd: (type: ContentItemType, name: string, extra?: NewItem) => Promise<ContentItem | null>;
  onDelete: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [bodyDraft, setBodyDraft] = useState(item.body_md);
  const [activeTab, setActiveTab] = useState<'details' | 'comments'>('details');
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { setBodyDraft(item.body_md); }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { comments, loading: commentsLoading, addComment, setResolved, deleteComment } = useContentItemComments(item.id);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentTs, setCommentTs] = useState('');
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
    const typed = commentTs.trim();
    const seconds = typed ? Number(typed) : videoRef.current ? Math.floor(videoRef.current.currentTime) : null;
    const ok = await addComment(body, Number.isFinite(seconds) ? seconds : null);
    setPostingComment(false);
    if (ok) { setCommentDraft(''); setCommentTs(''); }
  }

  // The clip itself wins. reference_video often holds a plain text note, which
  // used to hide the player on 20 of the 28 LTS cards.
  const clipLink = finishedClipLink(item);
  const videoLink = clipLink ?? (item.reference_video && /\/file\/d\//.test(item.reference_video) ? item.reference_video : null);

  const col = placeOf(item, sgNow()).col;
  const noteRef = useRef<HTMLTextAreaElement | null>(null);

  return (
    <div style={{ width: '96%', maxWidth: 1100, margin: '0 auto', padding: 'clamp(16px, 6vw, 40px) 0' }}>
      <Link href="/media" style={{ font: "600 12px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.5)', textDecoration: 'none' }}>
        ← Back to all videos
      </Link>

      <div style={{ background: '#fbfaf7', border: '1px solid rgba(0,0,0,.08)', borderRadius: 10, boxShadow: '0 2px 18px rgba(0,0,0,.05)', marginTop: 12 }}>
        <div style={{ padding: '24px 28px', borderBottom: '1px solid rgba(17,17,17,.08)', display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start' }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => { if (name.trim() && name !== item.name) saveField({ name: name.trim() }); }}
            style={{ flex: 1, font: "700 20px 'Inter Tight', sans-serif", color: '#111', border: 'none', outline: 'none', background: 'transparent' }}
          />
        </div>

        {!videoLink && youtubeEmbed(item.posted_footage) && (
          <div style={{ padding: '20px 28px 0' }}>
            <iframe src={youtubeEmbed(item.posted_footage)!} title={item.name} allow="fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" style={{ width: '100%', maxWidth: 720, aspectRatio: '16 / 9', border: 0, borderRadius: 8, background: '#111', display: 'block' }} />
          </div>
        )}
        {videoLink && (
          <div style={{ padding: '20px 28px 0' }}>
            <video ref={videoRef} src={`${streamSrc(videoLink)}?small=1`} controls playsInline preload="metadata" style={{ width: '100%', maxWidth: item.type === 'lf' || item.type === 'vsl' ? 720 : 320, maxHeight: '70vh', borderRadius: 8, background: '#111', display: 'block' }} />
            <a href={driveViewUrl(videoLink)} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 10, font: "600 12px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.55)' }}>Open in Google Drive ↗</a>
          </div>
        )}

        <div style={{ padding: '20px 28px 6px' }}>
          {!videoLink && item.raw_footage?.startsWith('https://') && (
            <a href={item.raw_footage} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginBottom: 12, font: "700 14px 'Inter Tight', sans-serif", color: '#024ADD' }}>{col === 'review' ? 'Watch it in Google Drive ↗' : 'Open the video folder ↗'}</a>
          )}
          <CardActions
            item={item} all={allItems} onUpdate={onUpdate} onAdd={onAdd}
            openNotes={comments.filter((c) => !c.resolved).length} draftingNote={!!commentDraft.trim()}
            onWriteNote={() => { setActiveTab('comments'); setTimeout(() => noteRef.current?.focus(), 50); }}
          />
        </div>

        <div style={{ display: 'flex', gap: 8, padding: '14px 28px 0' }}>
          <button onClick={() => setActiveTab('details')} style={{
            font: "700 11px 'Archivo', sans-serif", letterSpacing: '.05em', textTransform: 'uppercase',
            color: activeTab === 'details' ? '#fff' : 'rgba(17,17,17,.5)', background: activeTab === 'details' ? '#111' : 'rgba(17,17,17,.06)',
            border: 'none', borderRadius: 7, padding: '9px 16px', cursor: 'pointer',
          }}>Script</button>
          <button onClick={() => setActiveTab('comments')} style={{
            font: "700 11px 'Archivo', sans-serif", letterSpacing: '.05em', textTransform: 'uppercase',
            color: activeTab === 'comments' ? '#fff' : 'rgba(17,17,17,.5)', background: activeTab === 'comments' ? '#111' : 'rgba(17,17,17,.06)',
            border: 'none', borderRadius: 7, padding: '9px 16px', cursor: 'pointer',
          }}>{`Notes${comments.length > 0 ? ` (${comments.length})` : ''}`}</button>
          {saveMsg && <span style={{ font: "500 11px 'Inter Tight', sans-serif", color: '#3a9d5d', alignSelf: 'center' }}>{saveMsg}</span>}
        </div>

        {activeTab === 'details' ? (
          <div style={{ padding: '20px 28px 28px' }}>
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
              onClick={() => { if (confirm(`Delete "${item.name}"? This can't be undone.`)) onDelete(); }}
              style={{ font: "600 13px 'Inter Tight', sans-serif", color: '#c0392b', background: 'transparent', border: '1px solid rgba(192,57,43,.3)', borderRadius: 7, padding: '10px 18px', cursor: 'pointer', marginTop: 12 }}
            >Delete</button>
            </details>
          </div>
        ) : (
          <div style={{ padding: '20px 28px 28px' }}>
            {commentsLoading ? (
              <div style={{ font: "500 13px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.4)' }}>Loading…</div>
            ) : comments.length === 0 ? (
              <div style={{ font: "500 13px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.4)' }}>No notes yet.</div>
            ) : (
              comments.map((c) => (
                <div key={c.id} style={{ padding: '10px 0', borderTop: '1px solid rgba(17,17,17,.07)', opacity: c.resolved ? 0.45 : 1 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ font: "600 11px 'Inter Tight', sans-serif", color: /agent|^ai$/i.test(c.author) ? '#9a7a2e' : '#111' }}>{c.author}</span>
                    {c.video_timestamp_seconds != null && (
                      <button onClick={() => { if (videoRef.current) videoRef.current.currentTime = c.video_timestamp_seconds!; }}
                        style={{ font: "600 10px 'Inter Tight', sans-serif", color: '#9a7a2e', background: 'rgba(154,122,46,.1)', padding: '2px 7px', borderRadius: 20, border: 'none', cursor: 'pointer' }}>
                        {Math.floor(c.video_timestamp_seconds)}s
                      </button>
                    )}
                    <span style={{ flex: 1 }} />
                    <button onClick={() => setResolved(c.id, !c.resolved)} style={{ font: "600 11px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.5)', background: 'none', border: 'none', cursor: 'pointer' }}>{c.resolved ? 'Reopen' : 'Resolve'}</button>
                    <button onClick={() => deleteComment(c.id)} style={{ font: "600 11px 'Inter Tight', sans-serif", color: 'rgba(192,57,43,.55)', background: 'none', border: 'none', cursor: 'pointer' }}>Delete</button>
                  </div>
                  <div style={{ font: "500 14px 'Inter Tight', sans-serif", color: '#111', whiteSpace: 'pre-wrap' }}>{c.body}</div>
                </div>
              ))
            )}
            <div style={{ borderTop: '1px solid rgba(17,17,17,.08)', paddingTop: 14, marginTop: 8 }}>
              <textarea ref={noteRef} value={commentDraft} onChange={(e) => setCommentDraft(e.target.value)} placeholder="What needs changing…" style={{ ...fieldStyle, minHeight: 70, resize: 'vertical', marginBottom: 8 }} />
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <input value={commentTs} onChange={(e) => setCommentTs(e.target.value)} placeholder={videoLink ? 'Uses the video time' : 'Seconds (optional)'} style={{ ...fieldStyle, flex: '0 0 140px', width: 140 }} />
                <span style={{ flex: 1 }} />
                <button onClick={submitComment} disabled={postingComment} style={{ font: "600 13px 'Inter Tight', sans-serif", color: '#fff', background: '#111', border: 'none', borderRadius: 7, padding: '10px 18px', cursor: 'pointer', opacity: postingComment ? 0.6 : 1 }}>{postingComment ? 'Saving…' : 'Add note'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
