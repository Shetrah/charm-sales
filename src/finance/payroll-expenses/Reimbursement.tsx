/**
 * Reimbursement Processing
 * Payment processing and tracking
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function Reimbursement({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-reimbursement">
      <div className="page-header">
        <h1>Reimbursement</h1>
        <p>Payment processing and tracking</p>
      </div>

      <section className="reimbursement-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
