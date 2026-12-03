/**
 * Employee Expenses
 * Expense submission and approval
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function Expenses({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-expenses">
      <div className="page-header">
        <h1>Expenses</h1>
        <p>Expense submission and approval</p>
      </div>

      <section className="expenses-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
