'use client';
import Link from 'next/link';
import { useContentItems } from '@/lib/useContentItems';
import { sgNow, shortsGroups, splitName } from '@/lib/director';
import { ClipRows } from './ContentDirector';
import s from './director.module.css';

// Every short cut from one long video, and where each one is.
export default function ShortsOf({ id }: { id: string }) {
  const { items, loading } = useContentItems();
  const now = sgNow();
  const group = shortsGroups(items, now).find((g) => g.source.id === id);
  const n = group && splitName(group.source);
  return (
    <div className={s.wrap} style={{ maxWidth: 900 }}>
      <Link href="/media" className={s.crumb}>← All videos</Link>
      <div className={s.sheet} style={{ marginTop: 12 }}>
        {loading ? <span className={s.sm}>Loading…</span> : !group || !n ? <span>No shorts from this video yet.</span> : (
          <>
            <div className={s.head}><h1>{n.code} LTS</h1></div>
            <div>{n.title}<br /><span className={s.sm}>{group.place.line}</span></div>
            <ClipRows clips={group.clips} now={now} />
            <Link href={`/media/item/${id}`} className={s.lkb}>Open the long video</Link>
          </>
        )}
      </div>
    </div>
  );
}
