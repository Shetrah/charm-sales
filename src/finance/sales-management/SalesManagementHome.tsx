/**
 * Sales Management Hub
 * Routes to Order, Delivery, Invoicing, and Customer Statement pages
 */
import { NavLink } from 'react-router-dom';
import { FileText, Truck, Receipt, Users } from 'lucide-react';
import type { Profile } from '../../lib/data';

interface NavCard {
  title: string;
  icon: React.ReactNode;
  to: string;
  description: string;
}

const navCards: NavCard[] = [
  {
    title: 'Orders',
    icon: <FileText size={24} />,
    to: '/finance/sales-management/orders',
    description: 'Order entry, status tracking, fulfillment',
  },
  {
    title: 'Delivery',
    icon: <Truck size={24} />,
    to: '/finance/sales-management/delivery',
    description: 'Delivery notes, receipt filing, proof of delivery',
  },
  {
    title: 'Invoicing',
    icon: <Receipt size={24} />,
    to: '/finance/sales-management/invoicing',
    description: 'Customer invoices and billing',
  },
  {
    title: 'Customer Statements',
    icon: <Users size={24} />,
    to: '/finance/sales-management/statements',
    description: 'Account summaries and payment history',
  },
];

export default function SalesManagementHome({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-nav-hub">
      <div className="page-header">
        <h1>Sales Management</h1>
        <p>Order fulfillment, delivery, invoicing, and customer billing</p>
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
