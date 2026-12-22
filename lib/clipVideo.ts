import { driveFileId } from '@/lib/driveVideo';
import type { ContentItem } from '@/lib/types';

type ClipFields = Pick<ContentItem, 'type' | 'raw_footage'>;

// An LTS card's raw_footage is the finished clip itself (one Drive file).
// Every other type keeps raw footage or a folder there, so nothing on those
// cards is safe to play as "the clip" or to post.
export function finishedClipLink(item: ClipFields): string | null {
  if (item.type !== 'lts' || !item.raw_footage) return null;
  return driveFileId(item.raw_footage) ? item.raw_footage : null;
}

// Why this card cannot be posted, in words Brendan can act on. Null = it can.
export function cannotPostReason(item: ClipFields): string | null {
  if (finishedClipLink(item)) return null;
  if (item.type === 'lts') return 'No finished video on this card. Add the Drive link to the clip first.';
  return 'Only LTS clips can be posted from here so far.';
}
