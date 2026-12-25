'use client';
import { useState } from 'react';
import type { ClientUpdate, UpdateKind } from '@/lib/clientUpdates';
import type { toSharedSkillBundle } from '@/lib/shares';

type Bundle = ReturnType<typeof toSharedSkillBundle>;

const KIND_LABEL: Record<UpdateKind, string> = { skills: 'AI skills', ghl: 'GHL', sop: 'SOP' };
const KIND_STYLE: Record<UpdateKind, React.CSSProperties> = {
  skills: { background: '#e6edff', color: '#024ADD' },
  ghl: { background: '#111', color: '#fff' },
  sop: { background: '#f5ead0', color: '#6d4f0b' },
};
const FILTERS: { key: UpdateKind | 'all'; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'skills', label: 'AI skills' }, { key: 'ghl', label: 'GHL' }, { key: 'sop', label: 'SOPs' },
];
const SHOWN_FIRST = 6;

function niceDate(iso: string): string {
  if (!iso) return '-';
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// The client page: latest versions, what changed and what to do about it, then
// the skills list with the install and update prompts.
export default function SkillBundleView({ token, item, accessKey }: { token: string; item: Bundle; accessKey: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [filter, setFilter] = useState<UpdateKind | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const zipPath = `/api/share/${encodeURIComponent(token)}/bundle.zip`;
  const zipUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}${zipPath}?key=${encodeURIComponent(accessKey)}`;
  const installPrompt = `Install our skills. Download ${zipUrl} and unzip it. Copy every folder and .md file inside its skills folder into .claude/skills in this folder (make .claude/skills if it is not there). Tell me which skills are installed.`;
  const updatePrompt = `Update my skills. First read .claude/skills/VERSION.md in this folder and remember the version of each skill. Then download ${zipUrl} and unzip it. For each folder and .md file inside its skills folder, replace the one with the same name in .claude/skills. Do not delete or change anything else in .claude/skills. Then compare the new VERSION.md with the old one, and for each skill with a new version, read the "What's new" part of its SKILL.md and tell me in plain words what changed. Last, remind me to close and reopen Claude Code.`;

  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500); } catch { /* clipboard blocked */ }
  };

  const list = item.updates.filter((u) => filter === 'all' || u.kind === filter);
  const shown = showAll ? list : list.slice(0, SHOWN_FIRST);
  const lastSop = item.updates.find((u) => u.kind === 'sop');
  const lastUpdated = [item.updated, item.ghl.date, lastSop?.date ?? ''].sort().at(-1) ?? '';
  const pick = (k: UpdateKind | 'all') => { setFilter(k); setShowAll(false); setOpen(null); };

  const versions: { kind: UpdateKind; name: string; big: string; date: string }[] = [
    { kind: 'skills', name: 'AI skills', big: `${item.skills.length} skills`, date: item.updated },
    { kind: 'ghl', name: 'GHL template', big: `Version ${item.ghl.version}`, date: item.ghl.date },
    { kind: 'sop', name: 'SOPs', big: lastSop ? lastSop.title.split(':')[0] : '-', date: lastSop?.date ?? '' },
  ];

  const renderUpdate = (u: ClientUpdate) => {
    const isOpen = open === u.id;
    return (
      <div key={u.id} style={card}>
        <button
          onClick={() => setOpen(isOpen ? null : u.id)}
          aria-expanded={isOpen}
          style={{ display: 'flex', gap: 12, alignItems: 'flex-start', width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: '14px 16px', cursor: 'pointer', color: '#111' }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
              <span style={{ ...KIND_STYLE[u.kind], font: "700 11.5px 'Inter Tight', sans-serif", padding: '3px 8px', borderRadius: 6 }}>{KIND_LABEL[u.kind]}</span>
              <span style={small}>{niceDate(u.date)}</span>
            </span>
            <span style={{ display: 'block', font: "700 15px 'Inter Tight', sans-serif" }}>{u.title}</span>
            <span style={{ display: 'block', font: "500 13.5px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.7)', lineHeight: 1.5, marginTop: 3 }}>{u.summary}</span>
          </span>
          <span aria-hidden style={{ font: "700 13px 'Inter Tight', sans-serif", color: '#024ADD', whiteSpace: 'nowrap', paddingTop: 2 }}>{isOpen ? 'Close' : 'Open'}</span>
        </button>
        {isOpen && (
          <div style={{ borderTop: '1px solid rgba(17,17,17,.08)', padding: '14px 16px 16px' }}>
            <div style={{ font: "700 13px 'Inter Tight', sans-serif", color: '#111', marginBottom: 6 }}>What to do</div>
            {u.steps.length === 1
              ? <div style={step}>{u.steps[0]}</div>
              : <ol style={{ margin: 0, paddingLeft: 20, listStyle: 'decimal' }}>{u.steps.map((s) => <li key={s} style={step}>{s}</li>)}</ol>}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              {(u.prompt || u.kind === 'skills') && (
                <button onClick={() => copy(u.id, u.prompt ?? updatePrompt)} className="tap-44" style={btnBlue}>{copied === u.id ? 'Copied' : 'Copy update prompt'}</button>
              )}
              {u.link && <a href={u.link.url} target="_blank" rel="noreferrer" className="tap-44" style={btnBlue}>{u.link.label}</a>}
              {u.kind === 'skills' && <a href={zipUrl} className="tap-44" style={btn}>Download all skills</a>}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ width: '96%', maxWidth: 1000, margin: '0 auto', padding: 'clamp(24px, 6vw, 56px) 0' }}>
      <div style={{
        background: '#fbfaf7', border: '1px solid rgba(0,0,0,.08)', borderRadius: 10,
        boxShadow: '0 2px 18px rgba(0,0,0,.05)', padding: 'clamp(20px, 5vw, 40px) clamp(14px, 3vw, 44px) 32px',
      }}>
        <h1 style={{ font: "800 24px 'Archivo', sans-serif", color: '#111', letterSpacing: '-0.02em', margin: 0 }}>Updates</h1>
        <div style={{ ...small, margin: '4px 0 18px' }}>Last updated {niceDate(lastUpdated)}</div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 10 }}>
          {versions.map((v) => (
            <div key={v.kind} style={{ ...card, padding: '14px 16px' }}>
              <div style={small}>{v.name}</div>
              <div style={{ font: "800 19px 'Archivo', sans-serif", color: '#024ADD', letterSpacing: '-0.01em', margin: '3px 0' }}>{v.big}</div>
              <div style={small}>Last updated {niceDate(v.date)}</div>
              {v.kind === 'ghl' && (
                <a href={item.ghl.url} target="_blank" rel="noreferrer" style={{ ...small, color: '#024ADD', display: 'inline-block', marginTop: 8 }}>New GHL account? Get the template</a>
              )}
            </div>
          ))}
        </div>

        <h2 style={h2}>What&rsquo;s new</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {FILTERS.map((f) => (
            <button key={f.key} onClick={() => pick(f.key)} aria-pressed={filter === f.key} className="tap-44" style={filter === f.key ? btnBlue : btn}>{f.label}</button>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{shown.map(renderUpdate)}</div>
        {list.length > shown.length && (
          <button onClick={() => setShowAll(true)} className="tap-44" style={{ ...btn, marginTop: 12 }}>Show {list.length - shown.length} more</button>
        )}

        <h2 style={h2}>Install or update your AI skills</h2>
        <div style={{ ...small, marginBottom: 10 }}>
          {accessKey ? 'Paste into Claude Code, in your Acquire Clients License folder. These include your personal access key.' : 'Open this page again and enter your email to get prompts with your access key.'}
        </div>
        {[{ key: 'install', label: 'Install (first time)', text: installPrompt }, { key: 'update', label: 'Update', text: updatePrompt }].map((p) => (
          <div key={p.key} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ font: "600 12.5px 'Inter Tight', sans-serif", color: 'var(--ink-3)' }}>{p.label}</span>
              <button onClick={() => copy(p.key, p.text)} className="tap-44" style={btn}>{copied === p.key ? 'Copied' : 'Copy'}</button>
            </div>
            <div style={{ font: "500 12.5px 'Inter Tight', sans-serif", color: '#111', background: '#fff', border: '1px solid rgba(17,17,17,.1)', borderRadius: 8, padding: '10px 12px', lineHeight: 1.5, wordBreak: 'break-word' }}>{p.text}</div>
          </div>
        ))}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', margin: '30px 0 10px' }}>
          <h2 style={{ ...h2, margin: 0 }}>All {item.skills.length} skills</h2>
          <a href={zipUrl} className="tap-44" style={btn}>Download all skills</a>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {item.skills.map((s) => (
            <div key={s.slug} style={{ ...card, padding: '12px 16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ font: "700 14.5px 'Inter Tight', sans-serif", color: '#111' }}>{s.name}</span>
                <span style={small}>v{s.version} &middot; {niceDate(s.version_date)}</span>
              </div>
              {s.description && <div style={{ font: "500 12.5px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.6)', lineHeight: 1.45, marginTop: 4 }}>{s.description}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const small: React.CSSProperties = { font: "600 12.5px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.6)' };
const step: React.CSSProperties = { font: "500 13.5px 'Inter Tight', sans-serif", color: '#111', lineHeight: 1.6 };
const h2: React.CSSProperties = { font: "800 17px 'Archivo', sans-serif", color: '#111', letterSpacing: '-0.01em', margin: '30px 0 10px' };
const card: React.CSSProperties = { background: '#fff', border: '1px solid rgba(17,17,17,.09)', borderRadius: 10 };
const btn: React.CSSProperties = {
  font: "700 12.5px 'Inter Tight', sans-serif", borderRadius: 8, padding: '9px 14px', cursor: 'pointer', textDecoration: 'none',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  background: '#fff', color: '#111', border: '1px solid rgba(17,17,17,.15)', whiteSpace: 'nowrap',
};
const btnBlue: React.CSSProperties = { ...btn, background: '#024ADD', color: '#fff', border: '1px solid #024ADD' };
