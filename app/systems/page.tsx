import SystemsMap from '@/components/systems/SystemsMap';
import './systems.css';

// /systems: map of every stage of the customer journey and the systems behind
// it (GHL workflows, SOPs, portal, payment links). Tables: 0044_systems_map.sql.
export default function SystemsPage() {
  return <SystemsMap />;
}
