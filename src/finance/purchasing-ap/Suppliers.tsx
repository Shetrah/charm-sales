/**
 * Supplier Management
 * Supplier master data and management
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function Suppliers({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-suppliers">
      <div className="page-header">
        <h1>Suppliers</h1>
        <p>Supplier master data and management</p>
      </div>

      <section className="suppliers-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
