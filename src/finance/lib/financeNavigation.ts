/**
 * Finance Navigation
 * Central routing for all finance subsystems
 */
import { LayoutDashboard, ShoppingCart, Package, Banknote, Truck } from 'lucide-react';

export const financePages = [
  ['dashboard', 'Finance Dashboard', LayoutDashboard],
  ['sales-management', 'Sales Management', ShoppingCart],
  ['warehousing', 'Warehousing & Outbound', Package],
  ['payroll-expenses', 'Payroll & Expenses', Banknote],
  ['purchasing', 'Purchasing & AP', Truck],
] as const;

export function financePath(page: string): string {
  return page === 'dashboard' ? '/finance' : `/finance/${page}`;
}

export function financePage(path: string): string {
  const page = path.split('/')[2] || 'dashboard';
  return financePages.some(([key]) => key === page) ? page : 'dashboard';
}
