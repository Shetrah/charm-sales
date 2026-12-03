/**
 * Supplier Invoices
 * Invoice receipt, matching, and approval
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function SupplierInvoices({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-supplier-invoices">
      <div className="page-header">
        <h1>Supplier Invoices</h1>
        <p>Invoice receipt, matching, and approval</p>
      </div>

      <section className="supplier-invoices-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
