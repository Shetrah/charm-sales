/**
 * Finance Dashboard
 * Main financial overview, KPIs, cash flow, and summaries
 */
import { useQuery } from '@tanstack/react-query';
import type { Profile } from '../lib/data';
import { Loading, ErrorNotice } from '../components';

export default function FinanceDashboard({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-dashboard">
      <div className="page-header">
        <h1>Finance Dashboard</h1>
        <p>Financial overview and key performance indicators</p>
      </div>
      {/* Dashboard content to be implemented */}
      <div className="state">
        <Loading />
      </div>
    </main>
  );
}
