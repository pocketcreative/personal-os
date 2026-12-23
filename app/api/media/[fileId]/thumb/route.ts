import { NextRequest } from 'next/server';
import { serviceClient } from '@/lib/supabase';

// The small picture for one video, from the private clip-previews bucket
// (made by ~/bin/content_thumbs.py on the Mac mini). 404 = no picture yet.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  if (!/^[\w-]+$/.test(fileId)) return new Response(null, { status: 400 });
  const { data } = await serviceClient().storage.from('clip-previews').download(`${fileId}.jpg`);
  if (!data) return new Response(null, { status: 404 });
  return new Response(data, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800' } });
}
