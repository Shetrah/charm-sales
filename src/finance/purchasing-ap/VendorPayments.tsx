/**
 * Vendor Payments
 * Payment processing and reconciliation
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function VendorPayments({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-vendor-payments">
      <div className="page-header">
        <h1>Vendor Payments</h1>
        <p>Payment processing and reconciliation</p>
      </div>

      <section className="vendor-payments-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
