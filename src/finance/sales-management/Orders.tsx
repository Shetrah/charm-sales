/**
 * Sales Orders Management
 * Order entry, tracking, and fulfillment
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function Orders({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-orders">
      <div className="page-header">
        <h1>Sales Orders</h1>
        <p>Order entry, status tracking, and fulfillment</p>
      </div>

      <section className="orders-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
