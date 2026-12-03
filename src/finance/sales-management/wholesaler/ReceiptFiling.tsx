/**
 * Wholesaler - Delivery Receipt Filing
 * File and manage delivery receipts and proof of delivery for wholesaler customers
 */
import { useState } from 'react';
import { Upload, Download, FileCheck2 } from 'lucide-react';
import type { Profile } from '../../../lib/data';
import { Loading } from '../../../components';
import { DynamicButton } from '../../../DynamicButton';

export default function ReceiptFiling({ scope, profile }: { scope: string; profile: Profile }) {
  const [loading, setLoading] = useState(false);

  return (
    <main className="content finance-receipt-filing">
      <div className="page-header">
        <div>
          <h1>Wholesaler - Delivery Receipt Filing</h1>
          <p>File and manage delivery receipts and proof of delivery for wholesaler customers</p>
        </div>
        <DynamicButton className="primary">
          <Upload size={16} /> Upload Receipt
        </DynamicButton>
      </div>

      <section className="receipt-filing-section card">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
