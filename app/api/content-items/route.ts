import { NextRequest, NextResponse } from 'next/server';
import { numberedName } from '@/lib/director';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { CONTENT_ITEM_TYPES, DEFAULT_STAGE, DEFAULT_STATUS, STAGE_OPTIONS, STATUS_OPTIONS, type ContentItemType } from '@/lib/types';

// Every real content_items column except body_md -- confirmed against
// migrations 0034/0035/0036/0038, not guessed. body_md is the one field
// that's genuinely heavy (real measured: 77 items, 180,663 chars total, up
// to 16,007 on a single item) and the one field CalendarView's unscoped
// cross-type fetch never reads, so ?summary=1 drops it from the select
// entirely rather than fetching and discarding it.
const SUMMARY_COLUMNS = 'id,user_id,type,name,stage,status,post_date,post_time,raw_footage,posted_footage,finished_video,agent_note,source_item_id,reference_video,asset_link,platforms,caption,zernio_post_ids,sort_order,notion_page_id,created_at,updated_at';

// GET /api/content-items -- optional ?type=lf filters to one board; omitted
// returns every type together, which is exactly what the unified calendar
// needs (one real query across all 5 types, no UNION -- see migration 0034).
// Optional ?summary=1 excludes body_md (see SUMMARY_COLUMNS above) -- used by
// CalendarView, which only ever reads post_date/post_time/name/type/stage/
// status, never the content itself. Board and item-detail reads still use
// the default full select, since the board's own search box filters on
// body_md too (see ContentBoard's visibleItems) and the detail page edits it.
export async function GET(req: NextRequest) {
  const type = req.nextUrl.searchParams.get('type');
  const summary = req.nextUrl.searchParams.get('summary') === '1';
  if (type && !CONTENT_ITEM_TYPES.includes(type as ContentItemType)) {
    return NextResponse.json({ error: `type must be one of: ${CONTENT_ITEM_TYPES.join(', ')}` }, { status: 400 });
  }
  const db = serviceClient();
  // Branched rather than `.select(summary ? SUMMARY_COLUMNS : '*')` -- supabase-js
  // computes each select()'s return type from its argument as a literal string at
  // compile time, and a ternary widens that to a union it can't parse (real
  // ParserError build failure, not a style preference).
  let query = summary
    ? db.from('content_items').select(SUMMARY_COLUMNS).eq('user_id', USER_ID)
    : db.from('content_items').select('*').eq('user_id', USER_ID);
  if (type) query = query.eq('type', type);
  // Manually-dragged items (sort_order set) come first, in that order;
  // items never dragged (sort_order still null) fall back to newest-first,
  // matching the pre-drag-reorder behavior exactly.
  const { data, error } = await query
    .order('sort_order', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Comment counts in one extra query, same N+1-avoidance pattern as /api/content.
  const ids = (data ?? []).map((p) => p.id as string);
  const counts = new Map<string, { total: number; unresolved: number }>();
  if (ids.length > 0) {
    const { data: comments } = await db.from('content_item_comments')
      .select('item_id, resolved').in('item_id', ids);
    for (const c of comments ?? []) {
      const entry = counts.get(c.item_id) ?? { total: 0, unresolved: 0 };
      entry.total++;
      if (!c.resolved) entry.unresolved++;
      counts.set(c.item_id, entry);
    }
  }
  const items = (data ?? []).map((p) => {
    const c = counts.get(p.id as string);
    return { ...p, comment_count: c?.total ?? 0, unresolved_comment_count: c?.unresolved ?? 0 };
  });
  return NextResponse.json(items, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (typeof body?.name !== 'string' || !body.name.trim()) {
    return NextResponse.json({ error: 'name required' }, { status: 400 });
  }
  const type = body.type as ContentItemType;
  if (!CONTENT_ITEM_TYPES.includes(type)) {
    return NextResponse.json({ error: `type must be one of: ${CONTENT_ITEM_TYPES.join(', ')}` }, { status: 400 });
  }
  const stage = typeof body.stage === 'string' && STAGE_OPTIONS[type].includes(body.stage) ? body.stage : DEFAULT_STAGE[type];

  const db = serviceClient();

  // A new item's content starts as a copy of this type's current template
  // (single markdown document, migration 0035) unless the caller passed its
  // own body_md explicitly.
  let bodyMd = typeof body.body_md === 'string' ? body.body_md : null;
  if (bodyMd === null) {
    const { data: tpl } = await db.from('content_templates').select('template_md').eq('type', type).maybeSingle();
    bodyMd = tpl?.template_md ?? '';
  }

  // The next free number, given here so two open screens never pick the same one.
  // "Make shorts" cards wait without a number: clips get theirs once they exist.
  let name = body.name.trim();
  if (body.unnumbered !== true) {
    const { data: names, error: namesErr } = await db.from('content_items').select('name').eq('user_id', USER_ID).eq('type', type);
    if (namesErr) return NextResponse.json({ error: namesErr.message }, { status: 500 });
    name = numberedName(type, name, (names ?? []).map((n) => n.name as string));
  }

  const { data, error } = await db.from('content_items').insert({
    user_id: USER_ID,
    type,
    name,
    stage,
    status: STATUS_OPTIONS[type].includes(body.status) ? body.status : DEFAULT_STATUS[type],
    post_date: body.post_date ?? null,
    post_time: body.post_time ?? null,
    raw_footage: body.raw_footage ?? null,
    posted_footage: body.posted_footage ?? null,
    finished_video: body.finished_video ?? null,
    agent_note: body.agent_note ?? null,
    source_item_id: type === 'lts' ? (body.source_item_id ?? null) : null,
    reference_video: body.reference_video ?? null,
    asset_link: type === 'lf' ? (body.asset_link ?? null) : null,
    platforms: body.platforms ?? [],
    caption: body.caption ?? null,
    body_md: bodyMd,
  }).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ...data, comment_count: 0, unresolved_comment_count: 0 }, { status: 201 });
}
