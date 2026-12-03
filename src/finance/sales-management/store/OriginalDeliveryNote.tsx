/**
 * Store - Original Delivery Note
 * Create, track, and manage original delivery documentation for store customers
 */
import { useState } from 'react';
import { Plus, Download, FileText } from 'lucide-react';
import type { Profile } from '../../../lib/data';
import { Loading, ErrorNotice } from '../../../components';
import { DynamicButton } from '../../../DynamicButton';

export default function OriginalDeliveryNote({ scope, profile }: { scope: string; profile: Profile }) {
  const [loading, setLoading] = useState(false);

  return (
    <main className="content finance-delivery-note">
      <div className="page-header">
        <div>
          <h1>Store - Original Delivery Note</h1>
          <p>Create and track original delivery documentation for store customers</p>
        </div>
        <DynamicButton className="primary">
          <Plus size={16} /> New Delivery Note
        </DynamicButton>
      </div>

      <section className="delivery-note-section card">
        <div className="state">
          <Loading />
        </div>
      </section>
    </main>
  );
}
