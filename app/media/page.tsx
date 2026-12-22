import ContentDirector from '@/components/media/ContentDirector';

export default async function MediaPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  return <ContentDirector initial={(await searchParams).f} />;
}
