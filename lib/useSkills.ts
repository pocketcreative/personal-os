'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readSaved, save } from '@/lib/savedCopy';
import type { Skill, SkillListItem, SopSystem } from '@/lib/types';

async function fetchSkills(): Promise<{ skills: SkillListItem[]; error: string | null }> {
  const res = await fetch('/api/skills');
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { skills: [], error: text || `Failed to load skills (${res.status})` };
  }
  return { skills: await res.json(), error: null };
}

// Fix 2: server-side search (?q=) against slug + full content, so the
// client never has to fetch full content just to search. Called debounced
// from SkillsBoard, not on every keystroke.
export async function searchSkills(q: string): Promise<SkillListItem[]> {
  const res = await fetch(`/api/skills?q=${encodeURIComponent(q)}`);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Search failed (${res.status})`);
  }
  return res.json();
}

interface SkillsState { skills: SkillListItem[]; loading: boolean; error: string | null; }

// The last copy seen in this tab. Shown straight away on return, then refreshed.
let lastSkills: SkillListItem[] | null = null;

// Same load-on-mount / event-refresh pattern as useAgentsRegistry. Fetches
// the lightweight list once (no `content` -- see SkillListItem) and /skills
// filters it client-side by `source` via the filter chip row, rather than
// two separate pages/API calls.
export function useSkills() {
  const [state, setState] = useState<SkillsState>({ skills: lastSkills ?? [], loading: !lastSkills, error: null });
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    const result = await fetchSkills();
    if (!result.error) { lastSkills = result.skills; save('skills', result.skills); }
    if (mountedRef.current) setState({ skills: result.skills, loading: false, error: result.error });
  }, []);

  useLayoutEffect(() => {
    const saved = lastSkills ? null : readSaved<SkillListItem>('skills');
    if (saved) setState({ skills: saved, loading: false, error: null });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    load();
    window.addEventListener('skills:refresh', load);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('skills:refresh', load);
    };
  }, [load]);

  return { skills: state.skills, loading: state.loading, error: state.error, reload: load };
}

export async function fetchSkill(slug: string): Promise<Skill> {
  const res = await fetch(`/api/skills/${encodeURIComponent(slug)}`);
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `Failed to load skill (${res.status})`);
  return res.json();
}

export async function saveSkillContent(
  slug: string, content: string, updated_at: string, systems?: SopSystem[],
): Promise<Skill & { warning: string | null }> {
  const res = await fetch(`/api/skills/${encodeURIComponent(slug)}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content, updated_at, systems }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(res.status === 409 ? SAVE_CONFLICT_MESSAGE : (text || `Save failed (${res.status})`));
  }
  return res.json();
}

// Shared exact string so a catch block can tell "the 409 conflict" apart
// from any other save failure without a separate status code round-tripping
// through the thrown Error -- see SkillDetail's use of this to recover
// automatically instead of leaving Save in a dead end.
export const SAVE_CONFLICT_MESSAGE = 'This skill changed elsewhere -- reload before saving.';

// Soft delete (archives, doesn't hard-delete the row -- see the DELETE
// handler's comment in app/api/skills/[slug]/route.ts).
export async function deleteSkill(slug: string): Promise<void> {
  const res = await fetch(`/api/skills/${encodeURIComponent(slug)}`, { method: 'DELETE' });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Delete failed (${res.status})`);
  }
}

// True rename (see app/api/skills/[slug]/rename/route.ts). The server's error
// text is plain JSON { error }, so unwrap it for the caller to show.
export async function renameSkill(slug: string, newSlug: string, updatedAt: string): Promise<Skill> {
  const res = await fetch(`/api/skills/${encodeURIComponent(slug)}/rename`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ new_slug: newSlug, updated_at: updatedAt }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(body.error || `Rename failed (${res.status})`);
  }
  return res.json();
}
