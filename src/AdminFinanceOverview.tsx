import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { rpc } from './lib/supabase';
import { supabase } from './lib/supabase';
import type { Profile, Row } from './lib/data';
import { nairobiDate } from './lib/data';
import { formatBusinessDateTime } from './lib/dates';
import { formatMoney } from './lib/presentation';
import { periodPresets, fetchAdminFinance, fetchAdminOutstanding, type AdminPeriod } from './lib/adminOverview';
import { Loading, ErrorNotice } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';

type Tab = 'Customer Accounts' | 'Requests & Expenses' | 'Cashbook' | 'Payroll';
const TABS: Tab[] = ['Customer Accounts', 'Requests & Expenses', 'Cashbook', 'Payroll'];

function PeriodBar({
  period,
  onSelect,
  customFrom,
  customTo,
  onCustomFrom,
  onCustomTo,
  today,
}: {
  period: AdminPeriod;
  onSelect: (p: AdminPeriod) => void;
  customFrom: string;
  customTo: string;
  onCustomFrom: (v: string) => void;
  onCustomTo: (v: string) => void;
  today: string;
}) {
  const presets = useMemo(() => periodPresets(today), [today]);
  const isCustom = !presets.some(p => p.from === period.from && p.to === period.to);
  return (
    <>
      <div className="admin-period-bar">
        {presets.map(p => (
          <button
            key={p.label}
            type="button"
            className={`admin-period-btn${!isCustom && period.label === p.label ? ' active' : ''}`}
            onClick={() => onSelect(p)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className={`admin-period-btn${isCustom ? ' active' : ''}`}
          onClick={() => onSelect({ from: customFrom, to: customTo, label: 'Custom' })}
        >
          Custom
        </button>
      </div>
      {isCustom && (
        <div className="admin-period-custom">
          <label htmlFor="fin-period-from">From</label>
          <input
            id="fin-period-from"
            type="date"
            value={customFrom}
            max={customTo}
            onChange={e => {
              if (e.target.value) {
                onCustomFrom(e.target.value);
                onSelect({ from: e.target.value, to: customTo, label: 'Custom' });
              }
            }}
          />
          <label htmlFor="fin-period-to">To</label>
          <input
            id="fin-period-to"
            type="date"
            value={customTo}
            min={customFrom}
            max={today}
            onChange={e => {
              if (e.target.value) {
                onCustomTo(e.target.value);
                onSelect({ from: customFrom, to: e.target.value, label: 'Custom' });
              }
            }}
          />
        </div>
      )}
    </>
  );
}

function safeRows(data: unknown): Row[] {
  if (!data) return [];
  if (Array.isArray((data as { rows?: Row[] }).rows)) return (data as { rows: Row[] }).rows;
  if (Array.isArray(data)) return data as Row[];
  return [];
}

export default function AdminFinanceOverview({ scope, profile }: { scope: string; profile: Profile }) {
  const { language, t } = usePreferences();
  const today = nairobiDate();
  const presets = useMemo(() => periodPresets(today), [today]);
  const defaultPeriod = presets.find(p => p.label === 'This Month') ?? presets[0];
  const [period, setPeriod] = useState<AdminPeriod>(defaultPeriod);
  const [customFrom, setCustomFrom] = useState(defaultPeriod.from);
  const [customTo, setCustomTo] = useState(defaultPeriod.to);
  const [tab, setTab] = useState<Tab>('Customer Accounts');

  const { from, to } = period;

  // KPI strip
  const kpiQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'kpi', from, to],
    queryFn: () => fetchAdminFinance(from, to),
  });

  const outstandingQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'outstanding'],
    queryFn: () => fetchAdminOutstanding(),
  });

  // Customer Accounts tab
  const accountsQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'accounts', from, to],
    enabled: tab === 'Customer Accounts',
    queryFn: async () => {
      const data = await rpc<unknown>('finance_client_account_statements', { p_from: from, p_to: to, p_page: 1 });
      return safeRows(data);
    },
  });

  const paymentsQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'payments', from, to],
    enabled: tab === 'Customer Accounts',
    queryFn: async () => {
      const data = await rpc<unknown>('finance_customer_payment_register', { p_from: from, p_to: to, p_status: '', p_page: 1 });
      return safeRows(data);
    },
  });

  // Requests & Expenses tab
  const requestsQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'requests', from, to],
    enabled: tab === 'Requests & Expenses',
    queryFn: async () => {
      const data = await rpc<unknown>('finance_register', { p_view: 'requests', p_from: from, p_to: to, p_status: '', p_owner: null, p_page: 1 });
      return safeRows(data);
    },
  });

  const expenditureQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'expenditure', from, to],
    enabled: tab === 'Requests & Expenses',
    queryFn: async () => {
      const data = await rpc<unknown>('finance_register', { p_view: 'expenditure', p_from: from, p_to: to, p_status: '', p_owner: null, p_page: 1 });
      return safeRows(data);
    },
  });

  // Cashbook tab
  const cashbookQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'cashbook', from, to],
    enabled: tab === 'Cashbook',
    queryFn: async () => {
      const data = await rpc<unknown>('finance_register', { p_view: 'cashbook', p_from: from, p_to: to, p_status: '', p_owner: null, p_page: 1 });
      return safeRows(data);
    },
  });

  // Payroll tab
  const firstOfMonth = from.substring(0, 7) + '-01';
  const payrollQuery = useQuery({
    queryKey: [scope, 'admin-fin', 'payroll', from, to],
    enabled: tab === 'Payroll',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('payroll_slips', { p_period: firstOfMonth });
      if (error) throw error;
      return safeRows(data);
    },
  });

  const kpi = kpiQuery.data;
  const outstanding = outstandingQuery.data;

  // Accounts totals
  const accountRows = accountsQuery.data ?? [];
  const accountTotals = accountRows.reduce(
    (acc: { opening: number; debits: number; credits: number; closing: number }, r: Row) => ({
      opening: acc.opening + Number(r.opening_balance ?? 0),
      debits: acc.debits + Number(r.period_debits ?? 0),
      credits: acc.credits + Number(r.period_credits ?? 0),
      closing: acc.closing + Number(r.closing_balance ?? 0),
    }),
    { opening: 0, debits: 0, credits: 0, closing: 0 },
  );

  // Payment summary
  const paymentRows = paymentsQuery.data ?? [];
  const verifiedPayments = paymentRows.filter((r: Row) => r.status === 'verified');
  const verifiedTotal = verifiedPayments.reduce((sum: number, r: Row) => sum + Number(r.amount ?? 0), 0);

  // Cashbook totals
  const cashRows = cashbookQuery.data ?? [];
  const cashIn = cashRows.filter((r: Row) => r.direction === 'in').reduce((sum: number, r: Row) => sum + Number(r.amount ?? 0), 0);
  const cashOut = cashRows.filter((r: Row) => r.direction === 'out').reduce((sum: number, r: Row) => sum + Number(r.amount ?? 0), 0);

  // Payroll totals
  const payrollRows = payrollQuery.data ?? [];
  const payrollNetTotal = payrollRows.reduce((sum: number, r: Row) => sum + Number(r.net_pay ?? 0), 0);

  return (
    <main className="content admin-dept-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">CHARM KENYA — FINANCE</span>
          <h1>{t('financeOverview')}</h1>
        </div>
        <PeriodBar
          period={period}
          onSelect={setPeriod}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFrom={setCustomFrom}
          onCustomTo={setCustomTo}
          today={today}
        />
      </div>

      {/* KPI Strip */}
      <div className="admin-kpi-strip">
        {kpiQuery.isPending ? (
          <Loading />
        ) : kpiQuery.isError ? (
          <ErrorNotice error={kpiQuery.error} retry={() => kpiQuery.refetch()} />
        ) : (
          <>
            <div className="admin-kpi-card admin-kpi-violet">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('operatingExpenses')}</span><span className="admin-kpi-icon" /></div>
              <div className="admin-kpi-value">{formatMoney(kpi?.operatingExpenses ?? '0.00', language)}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{period.label}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-teal">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('disbursedPeriod')}</span><span className="admin-kpi-icon" /></div>
              <div className="admin-kpi-value">{formatMoney(kpi?.disbursed ?? '0.00', language)}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{period.label}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-amber">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('requestsPending')}</span><span className="admin-kpi-icon" /></div>
              <div className="admin-kpi-value">{kpi?.requestsPending ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-blue">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('customerOutstanding')}</span><span className="admin-kpi-icon" /></div>
              <div className="admin-kpi-value">
                {outstandingQuery.isPending ? '…' : formatMoney(outstanding?.customerOutstanding ?? '0.00', language)}
              </div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
          </>
        )}
      </div>

      {/* Tabs */}
      <div className="admin-dept-tabs">
        {TABS.map(tabItem => (
          <button
            key={tabItem}
            type="button"
            className={`admin-dept-tab${tab === tabItem ? ' active' : ''}`}
            onClick={() => setTab(tabItem)}
          >
            {tabItem === 'Customer Accounts' ? t('customerAccounts')
              : tabItem === 'Requests & Expenses' ? t('requestsExpenses')
              : tabItem === 'Cashbook' ? t('cashbookTab')
              : t('payrollTab')}
          </button>
        ))}
      </div>

      {/* Customer Accounts Tab */}
      {tab === 'Customer Accounts' && (
        <div>
          {accountsQuery.isPending ? (
            <Loading />
          ) : accountsQuery.isError ? (
            <ErrorNotice error={accountsQuery.error} retry={() => accountsQuery.refetch()} />
          ) : (
            <>
              {!paymentsQuery.isPending && !paymentsQuery.isError && (
                <div style={{ marginBottom: 10, fontSize: 11.5, color: 'var(--cm-muted)' }}>
                  Verified payments this period: <strong>{verifiedPayments.length}</strong> totalling <strong>{formatMoney(verifiedTotal.toFixed(2), language)}</strong>
                </div>
              )}
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>{t('openingBalance')}</th>
                      <th>{t('periodDebits')}</th>
                      <th>{t('periodCredits')}</th>
                      <th>{t('closingBalance')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accountRows.map((r: Row, i: number) => (
                      <tr key={r.client_id ?? i}>
                        <td>{r.client_name ?? r.client_id ?? '—'}</td>
                        <td>{formatMoney(r.opening_balance ?? '0.00', language)}</td>
                        <td>{formatMoney(r.period_debits ?? '0.00', language)}</td>
                        <td>{formatMoney(r.period_credits ?? '0.00', language)}</td>
                        <td>{formatMoney(r.closing_balance ?? '0.00', language)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Totals</td>
                      <td>{formatMoney(accountTotals.opening.toFixed(2), language)}</td>
                      <td>{formatMoney(accountTotals.debits.toFixed(2), language)}</td>
                      <td>{formatMoney(accountTotals.credits.toFixed(2), language)}</td>
                      <td>{formatMoney(accountTotals.closing.toFixed(2), language)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div style={{ marginTop: 10 }}>
                <Link to="/balances">View All Customer Balances →</Link>
              </div>
            </>
          )}
        </div>
      )}

      {/* Requests & Expenses Tab */}
      {tab === 'Requests & Expenses' && (
        <div>
          {requestsQuery.isPending ? (
            <Loading />
          ) : requestsQuery.isError ? (
            <ErrorNotice error={requestsQuery.error} retry={() => requestsQuery.refetch()} />
          ) : (
            <>
              <h3 style={{ fontSize: 12, fontWeight: 720, marginBottom: 8 }}>Finance Requests</h3>
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr>
                      <th>Owner</th>
                      <th>Purpose</th>
                      <th>Category</th>
                      <th>Status</th>
                      <th>Amount</th>
                      <th>Disbursed</th>
                      <th>Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(requestsQuery.data ?? []).map((r: Row, i: number) => (
                      <tr key={r.id ?? i}>
                        <td>{r.owner_name ?? r.owner_id ?? '—'}</td>
                        <td>{r.purpose ?? '—'}</td>
                        <td>{r.category_name ?? r.category ?? '—'}</td>
                        <td><span className={`badge ${r.status ?? 'pending'}`}>{r.status ?? 'pending'}</span></td>
                        <td>{formatMoney(r.amount ?? '0.00', language)}</td>
                        <td>{formatMoney(r.disbursed ?? '0.00', language)}</td>
                        <td>{formatMoney(r.outstanding ?? '0.00', language)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {expenditureQuery.isPending ? (
            <Loading />
          ) : expenditureQuery.isError ? (
            <ErrorNotice error={expenditureQuery.error} retry={() => expenditureQuery.refetch()} />
          ) : (
            <>
              <h3 style={{ fontSize: 12, fontWeight: 720, margin: '16px 0 8px' }}>Expenditure</h3>
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr>
                      <th>Purpose / Description</th>
                      <th>Category</th>
                      <th>Amount</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(expenditureQuery.data ?? []).map((r: Row, i: number) => (
                      <tr key={r.id ?? i}>
                        <td>{r.purpose ?? r.description ?? '—'}</td>
                        <td>{r.category_name ?? r.category ?? '—'}</td>
                        <td>{formatMoney(r.amount ?? '0.00', language)}</td>
                        <td>{r.occurred_at ? formatBusinessDateTime(r.occurred_at, language) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Cashbook Tab */}
      {tab === 'Cashbook' && (
        <div>
          {cashbookQuery.isPending ? (
            <Loading />
          ) : cashbookQuery.isError ? (
            <ErrorNotice error={cashbookQuery.error} retry={() => cashbookQuery.refetch()} />
          ) : (
            <>
              <div style={{ marginBottom: 10, fontSize: 11.5, color: 'var(--cm-muted)' }}>
                Total incoming: <strong>{formatMoney(cashIn.toFixed(2), language)}</strong> · Total outgoing: <strong>{formatMoney(cashOut.toFixed(2), language)}</strong>
              </div>
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr>
                      <th>Direction</th>
                      <th>Kind</th>
                      <th>Amount</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashRows.map((r: Row, i: number) => (
                      <tr key={r.id ?? i}>
                        <td><span className={`badge ${r.direction === 'in' ? 'active' : 'pending'}`}>{r.direction ?? '—'}</span></td>
                        <td>{r.kind ?? r.type ?? '—'}</td>
                        <td>{formatMoney(r.amount ?? '0.00', language)}</td>
                        <td>{r.occurred_at ? formatBusinessDateTime(r.occurred_at, language) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Payroll Tab */}
      {tab === 'Payroll' && (
        <div>
          {payrollQuery.isPending ? (
            <Loading />
          ) : payrollQuery.isError ? (
            <ErrorNotice error={payrollQuery.error} retry={() => payrollQuery.refetch()} />
          ) : (
            <div className="admin-dept-table-wrap">
              <table className="admin-dept-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Basic Salary</th>
                    <th>Net Pay</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {payrollRows.map((r: Row, i: number) => (
                    <tr key={r.id ?? i}>
                      <td>{r.employee_name ?? '—'}</td>
                      <td>{formatMoney(r.basic_salary ?? '0.00', language)}</td>
                      <td>{formatMoney(r.net_pay ?? '0.00', language)}</td>
                      <td><span className={`badge ${r.status ?? 'pending'}`}>{r.status ?? 'pending'}</span></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>Total Net Pay</td>
                    <td>{formatMoney(payrollNetTotal.toFixed(2), language)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
