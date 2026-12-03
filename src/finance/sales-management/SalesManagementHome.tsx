/**
 * Sales Management Module
 * Order fulfillment, delivery, invoicing, and customer billing
 */
import { NavLink, Routes, Route, Navigate } from 'react-router-dom';
import { FileText, Truck, Receipt, Users, Package } from 'lucide-react';
import type { Profile } from '../../lib/data';
import { Suspense, lazy } from 'react';
import { Loading } from '../../components';

// Main pages
const SalesManagementHome = lazy(() => import('./SalesManagementHome'));
const Orders = lazy(() => import('./Orders'));
const Invoicing = lazy(() => import('./Invoicing'));
const CustomerStatements = lazy(() => import('./CustomerStatements'));

// Store delivery pages
const StoreHub = lazy(() => import('./store/StoreHub'));
const StoreDeliveryNote = lazy(() => import('./store/OriginalDeliveryNote'));
const StoreReceiptFiling = lazy(() => import('./store/ReceiptFiling'));

// Wholesaler delivery pages
const WholesalerHub = lazy(() => import('./wholesaler/WholesalerHub'));
const WholesalerDeliveryNote = lazy(() => import('./wholesaler/OriginalDeliveryNote'));
const WholesalerReceiptFiling = lazy(() => import('./wholesaler/ReceiptFiling'));

// Agent delivery pages
const AgentHub = lazy(() => import('./agent/AgentHub'));
const AgentDeliveryNote = lazy(() => import('./agent/OriginalDeliveryNote'));
const AgentReceiptFiling = lazy(() => import('./agent/ReceiptFiling'));

interface NavItem {
  label: string;
  icon: React.ReactNode;
  to: string;
}

const mainNav: NavItem[] = [
  { label: 'Dashboard', icon: <FileText size={18} />, to: '/finance/sales-management' },
  { label: 'Orders', icon: <Package size={18} />, to: '/finance/sales-management/orders' },
  { label: 'Store', icon: <Users size={18} />, to: '/finance/sales-management/store' },
  { label: 'Wholesaler', icon: <Truck size={18} />, to: '/finance/sales-management/wholesaler' },
  { label: 'Agent', icon: <Package size={18} />, to: '/finance/sales-management/agent' },
  { label: 'Invoicing', icon: <Receipt size={18} />, to: '/finance/sales-management/invoicing' },
  { label: 'Statements', icon: <FileText size={18} />, to: '/finance/sales-management/statements' },
];

export default function SalesManagementRouter({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <div className="sales-management-module">
      <nav className="sales-management-nav">
        {mainNav.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            {item.icon}
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <Suspense fallback={<div className="content"><Loading /></div>}>
        <Routes>
          <Route path="/" element={<SalesManagementHome scope={scope} profile={profile} />} />
          <Route path="/orders" element={<Orders scope={scope} profile={profile} />} />
          <Route path="/invoicing" element={<Invoicing scope={scope} profile={profile} />} />
          <Route path="/statements" element={<CustomerStatements scope={scope} profile={profile} />} />

          {/* Store customer deliveries */}
          <Route path="/store" element={<StoreHub scope={scope} profile={profile} />} />
          <Route path="/store/delivery-note" element={<StoreDeliveryNote scope={scope} profile={profile} />} />
          <Route path="/store/receipt-filing" element={<StoreReceiptFiling scope={scope} profile={profile} />} />

          {/* Wholesaler customer deliveries */}
          <Route path="/wholesaler" element={<WholesalerHub scope={scope} profile={profile} />} />
          <Route path="/wholesaler/delivery-note" element={<WholesalerDeliveryNote scope={scope} profile={profile} />} />
          <Route path="/wholesaler/receipt-filing" element={<WholesalerReceiptFiling scope={scope} profile={profile} />} />

          {/* Agent customer deliveries */}
          <Route path="/agent" element={<AgentHub scope={scope} profile={profile} />} />
          <Route path="/agent/delivery-note" element={<AgentDeliveryNote scope={scope} profile={profile} />} />
          <Route path="/agent/receipt-filing" element={<AgentReceiptFiling scope={scope} profile={profile} />} />

          <Route path="*" element={<Navigate to="/finance/sales-management" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}
