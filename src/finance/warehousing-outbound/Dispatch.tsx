/**
 * Order Dispatch
 * Order picking, packing, and dispatch management
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function Dispatch({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-dispatch">
      <div className="page-header">
        <h1>Order Dispatch</h1>
        <p>Order picking, packing, and dispatch management</p>
      </div>

      <section className="dispatch-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
