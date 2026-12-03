/**
 * Purchase Orders
 * PO creation, tracking, and fulfillment
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function PurchaseOrders({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-purchase-orders">
      <div className="page-header">
        <h1>Purchase Orders</h1>
        <p>PO creation, tracking, and fulfillment</p>
      </div>

      <section className="purchase-orders-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
