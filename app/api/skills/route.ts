import { NextRequest, NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { readTrigger } from '@/lib/skillFile';

type ListRow = { id: string; version: string; updated_at: string; [key: string]: unknown };

// Everything except `content`, which is 1.7 MB across all skills.
const LIST_COLUMNS = 'id,user_id,slug,version,version_date,sync_to_local,source,synced_hash,last_synced_at,status,created_at,updated_at,systems,audience,renamed_from,in_client_bundle';

// The trigger line has to be read out of `content`. Every content write bumps
// updated_at, so a warm server only re-reads skills that changed.
const triggers = new Map<string, { stamp: string; trigger: string | null }>();
const stampOf = (r: ListRow) => `${r.version}|${r.updated_at}`;

async function loadTriggers(db: ReturnType<typeof serviceClient>, rows: ListRow[]) {
  const need = rows.filter((r) => triggers.get(r.id)?.stamp !== stampOf(r));
  if (need.length === 0) return null;
  const { data, error } = await db.from('skills').select('id,version,updated_at,content').in('id', need.map((r) => r.id));
  if (error) return error;
  for (const r of data ?? []) triggers.set(r.id, { stamp: stampOf(r), trigger: readTrigger(r.content) });
  return null;
}

// Active by default; ?status=archived to see archived rows. Skills are
// created by the import script (scripts/import-skills.mjs, which writes
// directly via the service-role client, not through this route) -- POST
// exists for completeness/testing, not because the UI has a "New Skill"
// button in v1 (2.3.6).
//
// GET returns the lightweight list shape (SkillListItem: no `content`).
// `content` is only read server-side, for skills that changed (loadTriggers).
// Detail fetches (GET /api/skills/[slug]) still return full
// content; only the list view was the problem.
//
// ?q= runs a server-side search (Fix 2) across slug + content so the
// client never needs full content to search either. Two ILIKE queries
// (slug, content) merged in JS rather than a single PostgREST `.or()`
// filter string, which needs manual escaping for commas/parens in the
// search term -- not worth it for a search box.
export async function GET(req: NextRequest) {
  // Keep-alive ping: wake the function without reading the database (the full
  // read every 5-10 min used up Supabase's 5 GB egress, 10 Dec 2026).
  if (req.nextUrl.searchParams.get('warm') === '1') return NextResponse.json({ ok: true });
  const db = serviceClient();
  const status = req.nextUrl.searchParams.get('status') ?? 'active';
  const q = req.nextUrl.searchParams.get('q')?.trim() ?? '';

  const base = () => db.from('skills').select(LIST_COLUMNS)
    .eq('user_id', USER_ID).eq('status', status);

  let rows: ListRow[];
  if (q) {
    const [bySlug, byContent] = await Promise.all([
      base().ilike('slug', `%${q}%`),
      base().ilike('content', `%${q}%`),
    ]);
    if (bySlug.error) return NextResponse.json({ error: bySlug.error.message }, { status: 500 });
    if (byContent.error) return NextResponse.json({ error: byContent.error.message }, { status: 500 });
    const byId = new Map<string, ListRow>(
      [...(bySlug.data ?? []), ...(byContent.data ?? [])].map((r) => [r.id as string, r as ListRow]),
    );
    rows = [...byId.values()].sort((a, b) => (a.slug as string).localeCompare(b.slug as string));
  } else {
    const { data, error } = await base().order('slug', { ascending: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    rows = (data ?? []) as ListRow[];
  }

  const triggerErr = await loadTriggers(db, rows);
  if (triggerErr) return NextResponse.json({ error: triggerErr.message }, { status: 500 });

  const list = rows.map((rest) => ({ ...rest, systems: rest.systems ?? [], renamed_from: rest.renamed_from ?? null, audience: rest.audience ?? 'internal', in_client_bundle: rest.in_client_bundle === true, trigger_description: triggers.get(rest.id)?.trigger ?? null }));
  return NextResponse.json(list, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { slug, content, source } = body as { slug?: string; content?: string; source?: string };
  if (!slug || typeof content !== 'string') {
    return NextResponse.json({ error: 'slug and content are required' }, { status: 400 });
  }
  const db = serviceClient();
  const { data, error } = await db.from('skills')
    .insert({ user_id: USER_ID, slug, content, source: source ?? 'brendan' })
    .select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
