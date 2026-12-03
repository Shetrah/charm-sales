/**
 * Customer Invoicing
 * Generate, track, and manage customer invoices
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function Invoicing({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-invoicing">
      <div className="page-header">
        <h1>Customer Invoicing</h1>
        <p>Generate, track, and manage customer invoices</p>
      </div>

      <section className="invoicing-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
