import { Suspense } from 'react';
import ContentDirector from '@/components/media/ContentDirector';

// Pre-built page: ContentDirector reads ?f= in the browser, so opening Media
// does not wait on the server.
export default function MediaPage() {
  return <Suspense><ContentDirector /></Suspense>;
}
