// Builds the client skills bundle (migration 0043) and uploads it to the
// private `skill-files` bucket, where /api/share/[token]/bundle.zip serves it
// through a short signed link. Run on the Mac after any ticked skill changes.
//
// Usage:
//   node --env-file=.env.local scripts/push-skill-files.mjs            # dry run: lists skills, files, problems
//   node --env-file=.env.local scripts/push-skill-files.mjs --apply    # builds and uploads the zip
//
// What goes in the zip (skills/ at the root):
//   skills/<slug>/SKILL.md   the row's content, client lines only (filterForAudience), frontmatter kept
//   skills/<slug>/<files>    every other file in ~/.claude/skills/<slug>/ (not *.bak*, .DS_Store,
//                            __pycache__, examples/, or anything over 10 MB)
//   skills/<shared>.md       SHARED_FILES below (read by several skills from the skills root)
//   skills/VERSION.md        the bundle date and one line per skill
//
// Refuses (and uploads nothing) when:
//   - a ticked skill syncs to this Mac but the local SKILL.md is not the synced version
//     (hash differs from synced_hash), so the row and its files could be from different versions
//   - any shipped file still names Brendan or holds his private details (PERSONAL below)
//   - the zip is over 25 MB
// Rollback: the previous zip is kept as _bundle/previous.zip; copy it back in the Supabase dashboard.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, cpSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { filterForAudience } from '../lib/sopMarkdown.ts';

const APPLY = process.argv.includes('--apply');
const SKILLS_ROOT = path.join(os.homedir(), '.claude', 'skills');
const BUCKET = 'skill-files';
const ZIP_PATH = '_bundle/acquire-clients-skills.zip';
const PREV_PATH = '_bundle/previous.zip';
const SHARED_FILES = ['first-30-seconds-checklist.md', 'hook-checklist.md'];
const MAX_FILE = 10 * 1024 * 1024;
const MAX_ZIP = 25 * 1024 * 1024;
const SKIP = (rel) => /(^|\/)(\.DS_Store|__pycache__|examples)(\/|$)/.test(rel) || /\.bak/.test(rel) || /(^|\/)example-dan\.md$/.test(rel);
// Text that must not reach a client. Checked in every shipped text file.
const PERSONAL = /\bBrendan\b|Pocket Creative|pocketcreative|Dan Tay|\bDan\b|02\. Projects|03\. Areas|~\/Projects|\/Users\/|telegram-logs|haynes-documents/i;
const TEXT = /\.(md|txt|json|py|mjs|js|ts|html|css|swift|sh|ya?ml)$/i;

const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (SKIP(rel)) continue;
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full, base));
    else out.push({ rel, full, size: st.size });
  }
  return out;
}

function mentions(text) {
  return text.split('\n').map((l, i) => (PERSONAL.test(l) ? `${i + 1}: ${l.trim().slice(0, 110)}` : null)).filter(Boolean);
}

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: skills, error } = await db.from('skills')
  .select('slug,version,version_date,content,sync_to_local,synced_hash')
  .eq('status', 'active').eq('in_client_bundle', true).order('slug');
if (error) { console.error('Could not read skills:', error.message); process.exit(1); }
if (!skills.length) { console.error('No skills are ticked "Give to clients".'); process.exit(1); }

const problems = [];
const plan = [];
for (const s of skills) {
  const dir = path.join(SKILLS_ROOT, s.slug);
  const localMd = path.join(dir, 'SKILL.md');
  const hasLocal = existsSync(localMd);
  if (s.sync_to_local && hasLocal && sha256(readFileSync(localMd, 'utf8')) !== s.synced_hash) {
    problems.push(`${s.slug}: local SKILL.md is not the synced version (run sync-skills first)`);
  }
  const skillMd = filterForAudience(s.content ?? '', 'client');
  const m = mentions(skillMd);
  if (m.length) problems.push(`${s.slug}/SKILL.md names private details:\n    ${m.join('\n    ')}`);
  const files = hasLocal ? walk(dir).filter((f) => f.rel !== 'SKILL.md') : [];
  for (const f of files) {
    if (f.size > MAX_FILE) { problems.push(`${s.slug}/${f.rel}: over 10 MB, left out`); continue; }
    if (TEXT.test(f.rel)) {
      const fm = mentions(readFileSync(f.full, 'utf8'));
      if (fm.length) problems.push(`${s.slug}/${f.rel} names private details:\n    ${fm.slice(0, 6).join('\n    ')}${fm.length > 6 ? `\n    (+${fm.length - 6} more)` : ''}`);
    }
  }
  plan.push({ s, skillMd, files: files.filter((f) => f.size <= MAX_FILE), hasLocal });
}
for (const name of SHARED_FILES) {
  const full = path.join(SKILLS_ROOT, name);
  if (!existsSync(full)) { problems.push(`shared file missing: ${name}`); continue; }
  const m = mentions(readFileSync(full, 'utf8'));
  if (m.length) problems.push(`${name} names private details:\n    ${m.slice(0, 6).join('\n    ')}${m.length > 6 ? `\n    (+${m.length - 6} more)` : ''}`);
}

const updated = skills.reduce((max, s) => (s.version_date > max ? s.version_date : max), '');
console.log(`Client skills bundle, ${skills.length} skills, updated ${updated}`);
for (const p of plan) console.log(`  ${p.s.slug} v${p.s.version} (${p.s.version_date}): SKILL.md + ${p.files.length} files${p.hasLocal ? '' : ' (no local folder: SKILL.md only)'}`);
if (problems.length) {
  console.log(`\n${problems.length} problem(s), nothing uploaded:`);
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(APPLY ? 1 : 0);
}
if (!APPLY) { console.log('\nDry run OK. Run again with --apply to build and upload.'); process.exit(0); }

const tmp = mkdtempSync(path.join(os.tmpdir(), 'skill-bundle-'));
try {
  const root = path.join(tmp, 'skills');
  mkdirSync(root, { recursive: true });
  for (const p of plan) {
    const d = path.join(root, p.s.slug);
    mkdirSync(d, { recursive: true });
    writeFileSync(path.join(d, 'SKILL.md'), p.skillMd, 'utf8');
    for (const f of p.files) { mkdirSync(path.dirname(path.join(d, f.rel)), { recursive: true }); cpSync(f.full, path.join(d, f.rel)); }
  }
  for (const name of SHARED_FILES) cpSync(path.join(SKILLS_ROOT, name), path.join(root, name));
  writeFileSync(path.join(root, 'VERSION.md'),
    `# Acquire Clients Skills\n\nUpdated ${updated}.\n\n${plan.map((p) => `- ${p.s.slug}: v${p.s.version} (${p.s.version_date})`).join('\n')}\n`, 'utf8');
  const zipFile = path.join(tmp, 'bundle.zip');
  execFileSync('zip', ['-qrX', zipFile, 'skills'], { cwd: tmp });
  const bytes = readFileSync(zipFile);
  if (bytes.length > MAX_ZIP) { console.error(`Zip is ${(bytes.length / 1e6).toFixed(1)} MB, over the 25 MB limit. Nothing uploaded.`); process.exit(1); }

  const { error: bErr } = await db.storage.createBucket(BUCKET, { public: false });
  if (bErr && !/already exists/i.test(bErr.message)) { console.error('Bucket:', bErr.message); process.exit(1); }
  const { data: old } = await db.storage.from(BUCKET).download(ZIP_PATH);
  if (old) await db.storage.from(BUCKET).upload(PREV_PATH, old, { upsert: true, contentType: 'application/zip' });
  const { error: upErr } = await db.storage.from(BUCKET).upload(ZIP_PATH, bytes, { upsert: true, contentType: 'application/zip' });
  if (upErr) { console.error('Upload:', upErr.message); process.exit(1); }
  console.log(`\nUploaded ${(bytes.length / 1e6).toFixed(2)} MB to ${BUCKET}/${ZIP_PATH}${old ? ' (previous kept as _bundle/previous.zip)' : ''}.`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
