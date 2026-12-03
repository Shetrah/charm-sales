/**
 * Delivery Tracking
 * Outbound shipment tracking and proof of delivery
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function DeliveryTracking({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-delivery-tracking">
      <div className="page-header">
        <h1>Delivery Tracking</h1>
        <p>Outbound shipment tracking and proof of delivery</p>
      </div>

      <section className="delivery-tracking-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
