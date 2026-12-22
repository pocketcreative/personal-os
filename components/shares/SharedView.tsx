'use client';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { loadStoredImages } from '@/lib/boardImagesClient';
import { downloadTextFile } from '@/lib/downloadText';
import MarkdownContent from '@/components/skills/MarkdownContent';
import type { SharedBundleSkill, SharedCmsItem } from '@/lib/shares';

const ExcalidrawViewer = dynamic(() => import('@/components/boards/ExcalidrawViewer'), {
  ssr: false,
  loading: () => <div style={muted}>Loading&hellip;</div>,
});

type Shared =
  | { type: 'sop'; title: string; version: string; version_date: string; content: string }
  | { type: 'skill'; title: string; version: string; version_date: string; content: string; download?: string }
  | { type: 'board'; title: string; scene: { files: Record<string, unknown> } }
  | { type: 'cms'; title: string; items: SharedCmsItem[] }
  | { type: 'skill_bundle'; title: string; updated: string; skills: SharedBundleSkill[] };

// Shared with SkillDetail's downloadSkill via lib/downloadText, so
// downloaded filenames and mobile-download behaviour stay consistent
// app-wide. The public page already has `content` client side (it's what's
// rendered), so no fetch is needed.
// Skills download with their frontmatter (`download`), so the file uploads
// to claude.ai; the page itself still shows `content`.
function downloadShared(item: { title: string; version: string; content: string; download?: string }) {
  downloadTextFile(`${item.title}-v${item.version}.md`, item.download ?? item.content);
}

// The public page for a share link: one item, read only, no app chrome.
export default function SharedView({ token }: { token: string }) {
  const [item, setItem] = useState<Shared | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable' | 'password'>('loading');
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  // Skills bundle: unlocked with the partner's email, not a password.
  const [emailGate, setEmailGate] = useState(false);
  // Remembered on this device, so a reload (the unlock cookie lasts 12h) still
  // shows prompts with the key in them.
  const keyStore = `bundle_key_${token}`;
  const [bundleKey, setBundleKey] = useState(() => {
    try { return typeof window === 'undefined' ? '' : localStorage.getItem(keyStore) ?? ''; } catch { return ''; }
  });

  async function load(live: () => boolean) {
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}`, { cache: 'no-store' });
      if (res.status === 401) {
        const body = await res.json().catch(() => null) as { password_required?: boolean; email_required?: boolean } | null;
        if (live() && body?.password_required) { setEmailGate(!!body.email_required); setState('password'); return; }
        throw new Error('unavailable');
      }
      if (!res.ok) throw new Error('unavailable');
      const data = await res.json() as Shared;
      if (data.type === 'board') {
        const images = await loadStoredImages('', data.scene.files, new Map(),
          (fileId) => `/api/share/${encodeURIComponent(token)}/images/${encodeURIComponent(fileId)}`);
        data.scene = { ...data.scene, files: images.files };
      }
      if (live()) { setItem(data); setState('ready'); }
    } catch {
      if (live()) setState('unavailable');
    }
  }

  useEffect(() => {
    let alive = true;
    load(() => alive);
    return () => { alive = false; };
  }, [token]);

  async function submitPassword() {
    if (!password || pwBusy) return;
    setPwBusy(true);
    setPwError(null);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(emailGate ? { email: password } : { password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: string } | null;
        setPwError(
          body?.error === 'incorrect password' ? 'Wrong password, try again.'
            : body?.error === 'no access' ? 'This email doesn\u2019t have access. Use the email you signed up with, or message Brendan.'
              : 'Something went wrong, try again.',
        );
        return;
      }
      if (emailGate) {
        const body = await res.json().catch(() => null) as { key?: string } | null;
        setBundleKey(body?.key ?? '');
        try { if (body?.key) localStorage.setItem(keyStore, body.key); } catch { /* storage blocked */ }
      }
      setState('loading');
      await load(() => true);
    } finally {
      setPwBusy(false);
    }
  }

  if (state === 'loading') return <Centered><div style={muted}>Loading&hellip;</div></Centered>;

  if (state === 'password') {
    return (
      <Centered>
        <div style={{ width: 'min(320px, 90vw)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ font: "700 16px 'Inter Tight', sans-serif", color: '#111' }}>
            {emailGate ? 'Enter the email you signed up with' : 'This link is password protected'}
          </div>
          <input
            type={emailGate ? 'email' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitPassword(); }}
            placeholder={emailGate ? 'you@example.com' : 'Password'}
            autoFocus
            className="tap-44"
            style={{ font: "500 14px 'Inter Tight', sans-serif", padding: '10px 12px', border: '1px solid rgba(17,17,17,.18)', borderRadius: 8 }}
          />
          {pwError && <div style={{ font: "500 12.5px 'Inter Tight', sans-serif", color: '#b3261e' }}>{pwError}</div>}
          <button
            onClick={submitPassword}
            disabled={pwBusy || !password}
            className="tap-44"
            style={{
              font: "700 13px 'Inter Tight', sans-serif", color: '#fff', background: '#024ADD', border: 'none',
              borderRadius: 8, padding: '10px 16px', cursor: pwBusy ? 'default' : 'pointer', opacity: pwBusy || !password ? 0.6 : 1,
            }}
          >
            {pwBusy ? 'Checking…' : 'View'}
          </button>
        </div>
      </Centered>
    );
  }

  if (state === 'unavailable' || !item) {
    return <Centered><div style={{ font: "600 15px 'Inter Tight', sans-serif", color: '#111' }}>This link isn&apos;t available.</div></Centered>;
  }

  if (item.type === 'sop' || item.type === 'skill') {
    return (
      <div style={{ width: '96%', maxWidth: 1000, margin: '0 auto', padding: 'clamp(24px, 6vw, 56px) 0' }}>
        <div style={{
          background: '#fbfaf7', border: '1px solid rgba(0,0,0,.08)', borderRadius: 10,
          boxShadow: '0 2px 18px rgba(0,0,0,.05)', padding: 'clamp(20px, 5vw, 40px) clamp(18px, 3vw, 44px) 32px',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <h1 style={{ font: "800 22px 'Archivo', sans-serif", color: '#111', letterSpacing: '-0.02em', margin: 0 }}>{item.title}</h1>
            <button onClick={() => downloadShared(item)} style={btnSecondary}>Download</button>
          </div>
          <div style={{ font: "600 12.5px 'Inter Tight', sans-serif", color: 'var(--ink-3)', margin: '4px 0 18px' }}>
            v{item.version} &middot; {item.version_date}
          </div>
          {item.content.trim()
            ? <MarkdownContent content={item.content} />
            : <div style={muted}>Nothing written yet.</div>}
        </div>
      </div>
    );
  }

  if (item.type === 'skill_bundle') return <SkillBundleView token={token} item={item} accessKey={bundleKey} />;

  if (item.type === 'cms') {
    // The real entry point for a 'cms' share is /share/[token]/lf (the
    // server-side redirect in app/share/[token]/page.tsx) -- this only
    // renders if that redirect didn't happen for some reason, so it does
    // the same thing client side rather than falling through to the
    // Excalidraw board view below, which this item shape doesn't have.
    if (typeof window !== 'undefined') window.location.replace(`/share/${token}/lf`);
    return <Centered><div style={muted}>Redirecting&hellip;</div></Centered>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh', background: '#fff' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, padding: '10px 20px', borderBottom: '1px solid rgba(17,17,17,.08)' }}>
        <h1 style={{
          flex: 1, minWidth: 0, margin: 0, font: "800 18px 'Archivo', sans-serif", color: '#111', letterSpacing: '-0.02em',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {item.title}
        </h1>
        <span style={{ font: "500 12.5px 'Inter Tight', sans-serif", color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>View only</span>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <ExcalidrawViewer scene={item.scene} />
      </div>
    </div>
  );
}

// The client skills bundle: what's inside, one download, and the two prompts
// an agent pastes into Claude Code to install or update from this same link.
function SkillBundleView({ token, item, accessKey }: { token: string; item: { title: string; updated: string; skills: SharedBundleSkill[] }; accessKey: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const zipPath = `/api/share/${encodeURIComponent(token)}/bundle.zip`;
  const zipUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}${zipPath}?key=${encodeURIComponent(accessKey)}`;
  const prompts = [
    { key: 'install', label: 'Install (first time)', text: `Install our skills. Download ${zipUrl} and unzip it. Copy every folder and .md file inside its skills folder into .claude/skills in this folder (make .claude/skills if it is not there). Tell me which skills are installed.` },
    { key: 'update', label: 'Update', text: `Update my skills. Download ${zipUrl} again and unzip it. Replace everything in .claude/skills in this folder with the contents of its skills folder. Then read skills/VERSION.md and tell me what changed.` },
  ];
  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500); } catch { /* clipboard blocked */ }
  };
  return (
    <div style={{ width: '96%', maxWidth: 1000, margin: '0 auto', padding: 'clamp(24px, 6vw, 56px) 0' }}>
      <div style={{
        background: '#fbfaf7', border: '1px solid rgba(0,0,0,.08)', borderRadius: 10,
        boxShadow: '0 2px 18px rgba(0,0,0,.05)', padding: 'clamp(20px, 5vw, 40px) clamp(18px, 3vw, 44px) 32px',
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ font: "800 22px 'Archivo', sans-serif", color: '#111', letterSpacing: '-0.02em', margin: 0 }}>{item.title}</h1>
          <a href={zipUrl} style={{ ...btnSecondary, background: '#024ADD', color: '#fff', border: '1px solid transparent', textDecoration: 'none' }}>Download all skills</a>
        </div>
        <div style={{ font: "600 12.5px 'Inter Tight', sans-serif", color: 'var(--ink-3)', margin: '4px 0 20px' }}>
          {item.skills.length} skills &middot; updated {item.updated || '-'}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 28 }}>
          {item.skills.map((s) => (
            <div key={s.slug} style={{ background: '#fff', border: '1px solid rgba(17,17,17,.08)', borderRadius: 10, padding: '12px 16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ font: "700 14.5px 'Inter Tight', sans-serif", color: '#111' }}>{s.slug}</span>
                <span style={{ font: "600 11.5px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.45)' }}>v{s.version} &middot; {s.version_date}</span>
              </div>
              {s.description && <div style={{ font: "500 12.5px 'Inter Tight', sans-serif", color: 'rgba(17,17,17,.6)', lineHeight: 1.45, marginTop: 4 }}>{s.description}</div>}
            </div>
          ))}
        </div>
        <div style={{ font: "700 13px 'Inter Tight', sans-serif", color: '#111', marginBottom: 4 }}>Paste into Claude Code, in your project folder</div>
        <div style={{ ...muted, marginBottom: 10 }}>
          {accessKey ? 'These include your personal access key. They keep working while your access is active.' : 'Open this page again and enter your email to get prompts with your access key.'}
        </div>
        {prompts.map((p) => (
          <div key={p.key} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ font: "600 12.5px 'Inter Tight', sans-serif", color: 'var(--ink-3)' }}>{p.label}</span>
              <button onClick={() => copy(p.key, p.text)} className="tap-44" style={{ ...btnSecondary, padding: '6px 12px' }}>{copied === p.key ? 'Copied' : 'Copy'}</button>
            </div>
            <div style={{ font: "500 12.5px 'Inter Tight', sans-serif", color: '#111', background: '#fff', border: '1px solid rgba(17,17,17,.1)', borderRadius: 8, padding: '10px 12px', lineHeight: 1.5, wordBreak: 'break-word' }}>{p.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>{children}</div>;
}

const muted: React.CSSProperties = { font: "500 13px 'Inter Tight', sans-serif", color: 'var(--ink-3)' };
const btnSecondary: React.CSSProperties = {
  font: "700 12.5px 'Inter Tight', sans-serif", borderRadius: 8, padding: '9px 16px', cursor: 'pointer',
  background: '#fff', color: '#111', border: '1px solid rgba(17,17,17,.15)', whiteSpace: 'nowrap', flexShrink: 0,
};
