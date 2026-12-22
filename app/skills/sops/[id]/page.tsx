import SopDetail from '@/components/skills/SopDetail';

// The page itself holds no data (the component loads it), so build it once per
// address and serve it ready-made after that.
export function generateStaticParams() { return []; }

export default async function SopDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SopDetail id={id} />;
}
