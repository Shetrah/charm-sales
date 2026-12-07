/**
 * Finance Module Router
 * Routes to all finance subsystems
 */
import { Routes, Route, Navigate } from 'react-router-dom';
import type { Profile } from '../lib/data';
import { Suspense, lazy } from 'react';
import { Loading } from '../components';
import './finance-ui.css';

// Lazy load all subsystem components
const FinanceDashboard = lazy(() => import('../FinancePortal'));
const Payroll = lazy(() => import('../Payroll'));
const FieldTravel = lazy(() => import('../FieldTravel'));
const CashierWorkspace = lazy(() => import('../CashierWorkspace'));
export default function FinanceRouter({ scope, profile }: { scope: string; profile: Profile }) {
  const cashier = profile.role === 'cashier';
  return (
    <div className="finance-module">
      <Suspense fallback={<div className="content"><Loading /></div>}>
        <Routes>
          {/* Dashboard */}
          <Route path="/" element={cashier ? <Navigate to="/finance/cashier" replace /> : <FinanceDashboard scope={scope} profile={profile} />} />

          {/* Payroll uses its dedicated employee, payslip, and payment RPCs. */}
          <Route path="/payroll" element={cashier ? <Navigate to="/finance/cashier" replace /> : <Payroll scope={scope} profile={profile} />} />
          <Route path="/cashier" element={cashier ? <CashierWorkspace scope={scope} profile={profile} /> : <Navigate to="/finance" replace />} />
          <Route path="/cashier/receipts" element={cashier ? <CashierWorkspace scope={scope} profile={profile} initial="receipts" /> : <Navigate to="/finance" replace />} />
          <Route path="/cashier/releases" element={cashier ? <CashierWorkspace scope={scope} profile={profile} initial="releases" /> : <Navigate to="/finance" replace />} />
          <Route path="/travel" element={!cashier ? <FieldTravel scope={scope} profile={profile} initial="requests" /> : <Navigate to="/finance/cashier" replace />} />

          {/* Keep legacy subsystem URLs working by landing on their live finance registers. */}
          <Route path="/sales-management/*" element={<Navigate to="/finance/invoices" replace />} />
          <Route path="/warehousing/*" element={<Navigate to="/finance/goods_receipts" replace />} />
          <Route path="/purchasing/*" element={<Navigate to="/finance/purchases" replace />} />
          <Route path="/payroll-expenses/*" element={<Navigate to="/finance/payroll" replace />} />

          {/* FinancePortal handles the remaining finance registers and work queues. */}
          <Route path="*" element={cashier ? <Navigate to="/finance/cashier" replace /> : <FinanceDashboard scope={scope} profile={profile} />} />
        </Routes>
      </Suspense>
    </div>
  );
}
