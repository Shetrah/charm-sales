/**
 * Sales Delivery Management
 * Original Delivery Notes and Delivery Receipt Filing
 */
import { useState } from 'react';
import { FileText, Download } from 'lucide-react';
import type { Profile } from '../../lib/data';
import { Dialog, Loading } from '../../components';
import { DynamicButton } from '../../DynamicButton';

export default function Delivery({ scope, profile }: { scope: string; profile: Profile }) {
  const [view, setView] = useState<'notes' | 'receipts'>('notes');

  return (
    <main className="content finance-delivery">
      <div className="page-header">
        <h1>Delivery Management</h1>
        <p>Original delivery notes and receipt filing</p>
      </div>

      <div className="delivery-tabs">
        <DynamicButton
          className={view === 'notes' ? 'active' : ''}
          onClick={() => setView('notes')}
        >
          <FileText size={16} /> Original Delivery Note
        </DynamicButton>
        <DynamicButton
          className={view === 'receipts' ? 'active' : ''}
          onClick={() => setView('receipts')}
        >
          <FileText size={16} /> Delivery Receipt Filing
        </DynamicButton>
      </div>

      {view === 'notes' && <OriginalDeliveryNotes scope={scope} profile={profile} />}
      {view === 'receipts' && <DeliveryReceiptFiling scope={scope} profile={profile} />}
    </main>
  );
}

function OriginalDeliveryNotes({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <section className="delivery-section">
      <h2>Original Delivery Notes</h2>
      <p>Manage and track original delivery documentation</p>
      <div className="state">
        <Loading />
      </div>
    </section>
  );
}

function DeliveryReceiptFiling({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <section className="delivery-section">
      <h2>Delivery Receipt Filing</h2>
      <p>File and track delivery receipts</p>
      <div className="state">
        <Loading />
      </div>
    </section>
  );
}
