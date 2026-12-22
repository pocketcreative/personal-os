import ShortsOf from '@/components/media/ShortsOf';

// The page itself holds no data (the component loads it), so build it once per
// address and serve it ready-made after that.
export function generateStaticParams() { return []; }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ShortsOf id={(await params).id} />;
}
