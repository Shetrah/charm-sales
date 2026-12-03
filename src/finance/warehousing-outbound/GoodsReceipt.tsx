/**
 * Goods Receipt
 * Receipt of purchased goods, inspection, and QC
 */
import type { Profile } from '../../lib/data';
import { Loading } from '../../components';

export default function GoodsReceipt({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-goods-receipt">
      <div className="page-header">
        <h1>Goods Receipt</h1>
        <p>Receipt of purchased goods, inspection, and quality control</p>
      </div>

      <section className="goods-receipt-section">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
