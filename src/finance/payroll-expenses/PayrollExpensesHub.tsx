/**
 * Payroll & Employee Expenses Hub
 * Routes to Payroll, Travel Requests, Expenses, and Reimbursement pages
 */
import { NavLink } from 'react-router-dom';
import { Banknote, Plane, Receipt, CreditCard } from 'lucide-react';
import type { Profile } from '../../lib/data';

interface NavCard {
  title: string;
  icon: React.ReactNode;
  to: string;
  description: string;
}

const navCards: NavCard[] = [
  {
    title: 'Payroll',
    icon: <Banknote size={24} />,
    to: '/finance/payroll-expenses/payroll',
    description: 'Salary calculation, deductions, payslips',
  },
  {
    title: 'Travel Requests',
    icon: <Plane size={24} />,
    to: '/finance/payroll-expenses/travel',
    description: 'Travel authorization and reimbursement',
  },
  {
    title: 'Expenses',
    icon: <Receipt size={24} />,
    to: '/finance/payroll-expenses/expenses',
    description: 'Expense submission and approval',
  },
  {
    title: 'Reimbursement',
    icon: <CreditCard size={24} />,
    to: '/finance/payroll-expenses/reimbursement',
    description: 'Payment processing and tracking',
  },
];

export default function PayrollExpensesHub({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <main className="content finance-nav-hub">
      <div className="page-header">
        <h1>Payroll & Employee Expenses</h1>
        <p>Salary management, travel requests, and expense reimbursement</p>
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
