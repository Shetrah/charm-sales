/**
 * Wholesaler Customer Management
 * Delivery documentation and fulfillment for wholesale customers
 */
import { NavLink } from 'react-router-dom';
import { FileText, FileCheck2 } from 'lucide-react';
import type { Profile } from '../../../lib/data';

interface NavCard {
  title: string;
  icon: React.ReactNode;
  to: string;
  description: string;
}

const navCards: NavCard[] = [
  {
    title: 'Original Delivery Note',
    icon: <FileText size={24} />,
    to: '/finance/sales-management/wholesaler/delivery-note',
    description: 'Create and track original delivery documentation',
  },
  {
    title: 'Delivery Receipt Filing',
    icon: <FileCheck2 size={24} />,
    to: '/finance/sales-management/wholesaler/receipt-filing',
    description: 'File and manage delivery receipts and proof',
  },
];

export default function WholesalerHub({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-nav-hub">
      <div className="page-header">
        <h1>Wholesaler Deliveries</h1>
        <p>Manage delivery documentation and receipt filing for wholesale customers</p>
      </div>

      <div className="nav-cards-grid">
        {navCards.map(card => (
          <NavLink key={card.to} to={card.to} className="nav-card">
            <div className="card-icon">{card.icon}</div>
            <h3>{card.title}</h3>
            <p>{card.description}</p>
          </NavLink>
        ))}
      </div>
    </main>
  );
}
