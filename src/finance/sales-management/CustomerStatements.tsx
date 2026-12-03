/**
 * Customer Statements
 * Account summaries and payment history
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function CustomerStatements({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-customer-statements">
      <div className="page-header">
        <h1>Customer Statements</h1>
        <p>Account summaries and payment history</p>
      </div>

      <section className="statements-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
