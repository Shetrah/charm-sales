/**
 * Finance Module Router
 * Routes to all finance subsystems
 */
import { NavLink, Routes, Route, Navigate } from 'react-router-dom';
import { LayoutDashboard, ShoppingCart, Package, Banknote, Truck } from 'lucide-react';
import type { Profile } from '../lib/data';
import { Suspense, lazy } from 'react';
import { Loading } from '../components';

// Lazy load all subsystem components
const FinanceDashboard = lazy(() => import('./Dashboard'));
const SalesManagementHome = lazy(() => import('./sales-management/SalesManagementHome'));
const Orders = lazy(() => import('./sales-management/Orders'));
const Delivery = lazy(() => import('./sales-management/Delivery'));
const Invoicing = lazy(() => import('./sales-management/Invoicing'));
const CustomerStatements = lazy(() => import('./sales-management/CustomerStatements'));

const WarehousingHub = lazy(() => import('./warehousing-outbound/WarehousingHub'));
const GoodsReceipt = lazy(() => import('./warehousing-outbound/GoodsReceipt'));
const Inventory = lazy(() => import('./warehousing-outbound/Inventory'));
const Dispatch = lazy(() => import('./warehousing-outbound/Dispatch'));
const DeliveryTracking = lazy(() => import('./warehousing-outbound/DeliveryTracking'));

const PurchasingHub = lazy(() => import('./purchasing-ap/PurchasingHub'));
const Suppliers = lazy(() => import('./purchasing-ap/Suppliers'));
const PurchaseOrders = lazy(() => import('./purchasing-ap/PurchaseOrders'));
const SupplierInvoices = lazy(() => import('./purchasing-ap/SupplierInvoices'));
const VendorPayments = lazy(() => import('./purchasing-ap/VendorPayments'));

const PayrollExpensesHub = lazy(() => import('./payroll-expenses/PayrollExpensesHub'));
const Payroll = lazy(() => import('./payroll-expenses/Payroll'));
const TravelRequests = lazy(() => import('./payroll-expenses/TravelRequests'));
const Expenses = lazy(() => import('./payroll-expenses/Expenses'));
const Reimbursement = lazy(() => import('./payroll-expenses/Reimbursement'));

interface NavItem {
  label: string;
  icon: React.ReactNode;
  to: string;
}

const mainNav: NavItem[] = [
  { label: 'Dashboard', icon: <LayoutDashboard size={18} />, to: '/finance' },
  { label: 'Sales Management', icon: <ShoppingCart size={18} />, to: '/finance/sales-management' },
  { label: 'Warehousing', icon: <Package size={18} />, to: '/finance/warehousing' },
  { label: 'Purchasing', icon: <Truck size={18} />, to: '/finance/purchasing' },
  { label: 'Payroll & Expenses', icon: <Banknote size={18} />, to: '/finance/payroll-expenses' },
];

export default function FinanceRouter({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <div className="finance-module">
      <nav className="finance-nav">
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
          {/* Dashboard */}
          <Route path="/" element={<FinanceDashboard scope={scope} profile={profile} />} />

          {/* Sales Management */}
          <Route path="/sales-management/*" element={<SalesManagementRoutes scope={scope} profile={profile} />} />

          {/* Warehousing & Outbound */}
          <Route path="/warehousing/*" element={<WarehousingRoutes scope={scope} profile={profile} />} />

          {/* Purchasing & AP */}
          <Route path="/purchasing/*" element={<PurchasingRoutes scope={scope} profile={profile} />} />

          {/* Payroll & Expenses */}
          <Route path="/payroll-expenses/*" element={<PayrollExpensesRoutes scope={scope} profile={profile} />} />

          <Route path="*" element={<Navigate to="/finance" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}

function SalesManagementRoutes({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <Routes>
      <Route path="/" element={<SalesManagementHome scope={scope} profile={profile} />} />
      <Route path="/orders" element={<Orders scope={scope} profile={profile} />} />
      <Route path="/delivery" element={<Delivery scope={scope} profile={profile} />} />
      <Route path="/invoicing" element={<Invoicing scope={scope} profile={profile} />} />
      <Route path="/statements" element={<CustomerStatements scope={scope} profile={profile} />} />
      <Route path="*" element={<Navigate to="/finance/sales-management" replace />} />
    </Routes>
  );
}

function WarehousingRoutes({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <Routes>
      <Route path="/" element={<WarehousingHub scope={scope} profile={profile} />} />
      <Route path="/goods-receipt" element={<GoodsReceipt scope={scope} profile={profile} />} />
      <Route path="/inventory" element={<Inventory scope={scope} profile={profile} />} />
      <Route path="/dispatch" element={<Dispatch scope={scope} profile={profile} />} />
      <Route path="/delivery-tracking" element={<DeliveryTracking scope={scope} profile={profile} />} />
      <Route path="*" element={<Navigate to="/finance/warehousing" replace />} />
    </Routes>
  );
}

function PurchasingRoutes({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <Routes>
      <Route path="/" element={<PurchasingHub scope={scope} profile={profile} />} />
      <Route path="/suppliers" element={<Suppliers scope={scope} profile={profile} />} />
      <Route path="/purchase-orders" element={<PurchaseOrders scope={scope} profile={profile} />} />
      <Route path="/supplier-invoices" element={<SupplierInvoices scope={scope} profile={profile} />} />
      <Route path="/payments" element={<VendorPayments scope={scope} profile={profile} />} />
      <Route path="*" element={<Navigate to="/finance/purchasing" replace />} />
    </Routes>
  );
}

function PayrollExpensesRoutes({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <Routes>
      <Route path="/" element={<PayrollExpensesHub scope={scope} profile={profile} />} />
      <Route path="/payroll" element={<Payroll scope={scope} profile={profile} />} />
      <Route path="/travel" element={<TravelRequests scope={scope} profile={profile} />} />
      <Route path="/expenses" element={<Expenses scope={scope} profile={profile} />} />
      <Route path="/reimbursement" element={<Reimbursement scope={scope} profile={profile} />} />
      <Route path="*" element={<Navigate to="/finance/payroll-expenses" replace />} />
    </Routes>
  );
}
