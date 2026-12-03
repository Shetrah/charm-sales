/**
 * Travel Requests
 * Travel authorization and reimbursement
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function TravelRequests({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-travel-requests">
      <div className="page-header">
        <h1>Travel Requests</h1>
        <p>Travel authorization and reimbursement</p>
      </div>

      <section className="travel-requests-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
