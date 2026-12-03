/**
 * Purchasing & Accounts Payable Hub
 * Routes to Supplier, Purchase Orders, Invoices, and Payment pages
 */
import { NavLink } from 'react-router-dom';
import { Truck, FileText, Receipt, CreditCard } from 'lucide-react';
import type { Profile } from '../../lib/data';

interface NavCard {
  title: string;
  icon: React.ReactNode;
  to: string;
  description: string;
}

const navCards: NavCard[] = [
  {
    title: 'Suppliers',
    icon: <Truck size={24} />,
    to: '/finance/purchasing/suppliers',
    description: 'Supplier master data and management',
  },
  {
    title: 'Purchase Orders',
    icon: <FileText size={24} />,
    to: '/finance/purchasing/purchase-orders',
    description: 'PO creation, tracking, and fulfillment',
  },
  {
    title: 'Supplier Invoices',
    icon: <Receipt size={24} />,
    to: '/finance/purchasing/supplier-invoices',
    description: 'Invoice receipt, matching, and approval',
  },
  {
    title: 'Vendor Payments',
    icon: <CreditCard size={24} />,
    to: '/finance/purchasing/payments',
    description: 'Payment processing and reconciliation',
  },
];

export default function PurchasingHub({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-nav-hub">
      <div className="page-header">
        <h1>Purchasing & Accounts Payable</h1>
        <p>Supplier management, purchase orders, and vendor invoicing</p>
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
