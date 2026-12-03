/**
 * Warehousing & Outbound Hub
 * Routes to Goods Receipt, Inventory, Dispatch, and Delivery pages
 */
import { NavLink } from 'react-router-dom';
import { Package, Boxes, Truck, FileCheck2 } from 'lucide-react';
import type { Profile } from '../../lib/data';

interface NavCard {
  title: string;
  icon: React.ReactNode;
  to: string;
  description: string;
}

const navCards: NavCard[] = [
  {
    title: 'Goods Receipt',
    icon: <FileCheck2 size={24} />,
    to: '/finance/warehousing/goods-receipt',
    description: 'Receipt of purchased goods, inspection, QC',
  },
  {
    title: 'Inventory',
    icon: <Boxes size={24} />,
    to: '/finance/warehousing/inventory',
    description: 'Stock levels, locations, and movements',
  },
  {
    title: 'Dispatch',
    icon: <Truck size={24} />,
    to: '/finance/warehousing/dispatch',
    description: 'Order picking, packing, dispatch management',
  },
  {
    title: 'Delivery Tracking',
    icon: <Package size={24} />,
    to: '/finance/warehousing/delivery-tracking',
    description: 'Outbound shipment tracking and proof of delivery',
  },
];

export default function WarehousingHub({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-nav-hub">
      <div className="page-header">
        <h1>Warehousing & Outbound</h1>
        <p>Goods receipt, inventory management, and dispatch logistics</p>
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
