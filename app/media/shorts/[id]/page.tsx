import ShortsOf from '@/components/media/ShortsOf';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ShortsOf id={(await params).id} />;
}
