// Systems map (8 Dec 2026): shared types + field rules for /systems.
export const DEPTS = ['Marketing', 'Sales', 'Ops'] as const;
export const KINDS = ['Auto', 'Human', 'Portal', 'Link', 'Reference'] as const;
export const STATES = ['Active', 'In progress', 'Archived'] as const;

export interface SystemItem {
  id: string; stage_id: string; name: string; kind: string; state: string;
  url: string | null; url_label: string | null; note: string | null; issue: string | null;
  sort_order: number; updated_at: string;
}
export interface SystemStage {
  id: string; name: string; dept: string; description: string | null;
  sort_order: number; updated_at: string; items: SystemItem[];
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : undefined);
const opt = (v: unknown) => { const s = str(v); return s === undefined ? undefined : (s || null); };

// Builds a safe patch from a request body; unknown keys and bad enum values are dropped.
export function stagePatch(body: Record<string, unknown>) {
  const p: Record<string, unknown> = {};
  const name = str(body.name); if (name) p.name = name;
  if (typeof body.dept === 'string' && (DEPTS as readonly string[]).includes(body.dept)) p.dept = body.dept;
  const d = opt(body.description); if (d !== undefined) p.description = d;
  if (typeof body.sort_order === 'number') p.sort_order = body.sort_order;
  return p;
}

export function itemPatch(body: Record<string, unknown>) {
  const p: Record<string, unknown> = {};
  const name = str(body.name); if (name) p.name = name;
  if (typeof body.kind === 'string' && (KINDS as readonly string[]).includes(body.kind)) p.kind = body.kind;
  if (typeof body.state === 'string' && (STATES as readonly string[]).includes(body.state)) p.state = body.state;
  for (const k of ['url', 'url_label', 'note', 'issue'] as const) { const v = opt(body[k]); if (v !== undefined) p[k] = v; }
  if (typeof body.sort_order === 'number') p.sort_order = body.sort_order;
  if (typeof body.stage_id === 'string') p.stage_id = body.stage_id;
  return p;
}

// Case-insensitive search across stage and item text. A stage matches whole if
// its own name/description matches; otherwise only its matching items show.
export function filterStages(stages: SystemStage[], q: string): SystemStage[] {
  const t = q.trim().toLowerCase();
  if (!t) return stages;
  const hit = (...xs: (string | null)[]) => xs.some((x) => x?.toLowerCase().includes(t));
  return stages.flatMap((s) => {
    if (hit(s.name, s.description, s.dept)) return [s];
    const items = s.items.filter((i) => hit(i.name, i.note, i.issue, i.kind, i.state, i.url_label));
    return items.length ? [{ ...s, items }] : [];
  });
}
