import { describe, expect, it } from 'vitest';
import { cannotPostReason, finishedClipLink } from '@/lib/clipVideo';
import { zernioPostBody } from '@/lib/zernio';

const file = 'https://drive.google.com/file/d/abc123/view?usp=sharing';

describe('finishedClipLink', () => {
  it('uses the LTS clip file', () => {
    expect(finishedClipLink({ type: 'lts', raw_footage: file })).toBe(file);
    expect(cannotPostReason({ type: 'lts', raw_footage: file })).toBeNull();
  });
  it('refuses folders, empty links and plain text', () => {
    for (const raw_footage of ['https://drive.google.com/drive/folders/abc', null, 'Sean Podcast, Cam 1']) {
      expect(finishedClipLink({ type: 'lts', raw_footage })).toBeNull();
      expect(cannotPostReason({ type: 'lts', raw_footage })).toMatch(/No finished video/);
    }
  });
  it('never posts raw footage from other card types', () => {
    for (const type of ['lf', 'sf', 'ad', 'vsl'] as const) {
      expect(finishedClipLink({ type, raw_footage: file })).toBeNull();
      expect(cannotPostReason({ type, raw_footage: file })).toMatch(/Only LTS/);
    }
  });
});

describe('zernioPostBody', () => {
  const base = { content: 'Hi', videoUrl: 'https://media.zernio.com/temp/x.mp4', scheduledForISO: '2027-01-04T17:00:00', accountId: 'a1' };
  it('always carries the video', () => {
    for (const platform of ['instagram', 'facebook']) {
      expect(zernioPostBody({ ...base, platform }).mediaItems).toEqual([{ type: 'video', url: base.videoUrl }]);
    }
  });
  it('asks Facebook for a Reel and leaves Instagram to do it by itself', () => {
    expect(zernioPostBody({ ...base, platform: 'facebook' }).platforms[0]).toMatchObject({ platformSpecificData: { contentType: 'reel' } });
    expect(zernioPostBody({ ...base, platform: 'instagram' }).platforms[0]).not.toHaveProperty('platformSpecificData');
  });
});
