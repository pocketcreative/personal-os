import SkillDetail from '@/components/skills/SkillDetail';

// The page itself holds no data (the component loads it), so build it once per
// address and serve it ready-made after that.
export function generateStaticParams() { return []; }

export default async function SkillDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <SkillDetail slug={slug} />;
}
