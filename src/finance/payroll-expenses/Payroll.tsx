/**
 * Payroll Management
 * Salary calculation, deductions, payslips
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function PayrollPage({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-payroll">
      <div className="page-header">
        <h1>Payroll</h1>
        <p>Salary calculation, deductions, and payslips</p>
      </div>

      <section className="payroll-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
