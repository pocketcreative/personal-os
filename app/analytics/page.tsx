import { Suspense } from 'react';
import AnalyticsDashboard from '@/components/analytics/AnalyticsDashboard';

// Pre-built page: the dashboard reads its tab and filters from the URL in the browser.
export default function AnalyticsPage() {
  return <Suspense><AnalyticsDashboard /></Suspense>;
}
