/**
 * Inventory Management
 * Stock levels, locations, and movements
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function Inventory({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-inventory">
      <div className="page-header">
        <h1>Inventory Management</h1>
        <p>Stock levels, locations, and inventory movements</p>
      </div>

      <section className="inventory-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
