import { driveFileId } from '@/lib/driveVideo';
import type { ContentItem } from '@/lib/types';

type ClipFields = Pick<ContentItem, 'type' | 'raw_footage'> & { finished_video?: string | null };

// The finished video. An LTS card's raw_footage is the finished clip itself.
// Every other type keeps raw footage or a folder there, so only finished_video
// is safe to play as "the video" or to post.
export function finishedClipLink(item: ClipFields): string | null {
  const link = item.finished_video || (item.type === 'lts' ? item.raw_footage : null);
  return link && driveFileId(link) ? link : null;
}

// Why this card cannot be posted, in words Brendan can act on. Null = it can.
export function cannotPostReason(item: ClipFields): string | null {
  if (item.type === 'lf') return 'Long videos go to YouTube, which isn’t connected here yet.';
  if (item.type !== 'lts' && item.type !== 'sf') return 'Only shorts can be posted from here.';
  return finishedClipLink(item) ? null : 'No finished video on this card. Add the Drive link to it first.';
}
