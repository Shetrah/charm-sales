import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowLeft, BriefcaseBusiness, CalendarDays, Eye, FileText, Printer, Search, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorNotice, Loading } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';
import { formatBusinessDate } from './lib/dates';
import { type Row } from './lib/data';
import { openPrivateFile } from './lib/documents';
import { rpc } from './lib/supabase';

function cleanFilePart(value: unknown) {
  return String(value ?? '').normalize('NFKC').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80) || '员工';
}

export default function AdminEmploymentContracts({ scope }: { scope: string }) {
  const { t, language } = usePreferences();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<unknown>();
  const contracts = useQuery<Row[]>({
    queryKey: [scope, 'admin', 'employment-contracts'],
    queryFn: () => rpc<Row[]>('admin_hr_contract_register'),
    retry: false,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });
  const allRows = contracts.data ?? [];
  const rows = useMemo(() => allRows.filter(row => {
    if (status !== 'all' && row.status !== status) return false;
    const needle = search.trim().toLocaleLowerCase();
    return !needle || [row.employee_name, row.staff_code, row.department, row.position, row.title, row.email]
      .some(value => String(value ?? '').toLocaleLowerCase().includes(needle));
  }), [allRows, search, status]);
  const active = allRows.filter(row => row.status === 'active').length;
  const withFiles = allRows.filter(row => !!row.storage_path).length;

  async function openDocument(row: Row) {
    if (!row.storage_path || busyId !== null) return;
    setBusyId(Number(row.id)); setError(undefined);
    const tab = window.open('about:blank', '_blank');
    try {
      if (!tab) throw new Error('popupBlocked');
      const url = await openPrivateFile(String(row.storage_path), 180);
      tab.opener = null;
      tab.location.href = url;
    } catch (e) {
      tab?.close(); setError(e);
    } finally { setBusyId(null); }
  }

  async function downloadDocument(row: Row) {
    if (!row.storage_path || busyId !== null) return;
    setBusyId(Number(row.id)); setError(undefined);
    try {
      const prefix = language === 'zh' ? '劳动合同' : 'Employment_Contract';
      const filename = `${prefix}_${cleanFilePart(row.staff_code || row.employee_name)}_${row.id}.pdf`;
      const url = await openPrivateFile(String(row.storage_path), 180, filename);
      const link = document.createElement('a'); link.href = url; link.rel = 'noopener'; link.download = filename;
      document.body.appendChild(link); link.click(); link.remove();
    } catch (e) { setError(e); }
    finally { setBusyId(null); }
  }

  return <main className="content admin-module-page admin-contract-page">
    <div className="page-heading">
      <div><span className="eyebrow">{t('hr')} · {t('administratorFramework')}</span><h1>{t('employmentContract')}</h1><p>{t('adminContractsIntro')}</p></div>
      <Link className="admin-back-link" to="/admin/hr"><ArrowLeft size={16}/>{t('openHRDirectory')}</Link>
    </div>

    <section className="admin-contract-hero">
      <div className="admin-contract-hero-icon"><ShieldCheck size={23}/></div>
      <div><span>{t('adminContractRegister')}</span><h2>{t('adminContractHeroTitle')}</h2><p>{t('adminContractHeroHint')}</p></div>
      <DynamicButton type="button" className="admin-contract-refresh" disabled={contracts.isFetching} onClick={() => void queryClient.invalidateQueries({ queryKey: [scope, 'admin', 'employment-contracts'] })}>{t('refreshData')}</DynamicButton>
    </section>

    <section className="admin-contract-stats" aria-label={t('adminContractRegister')}>
      <article><span><Users size={17}/>{t('contractEmployees')}</span><strong>{contracts.isPending ? '—' : allRows.length}</strong><small>{t('contractEmployeesHint')}</small></article>
      <article><span><BriefcaseBusiness size={17}/>{t('activeContracts')}</span><strong>{contracts.isPending ? '—' : active}</strong><small>{t('activeContractsHint')}</small></article>
      <article><span><FileText size={17}/>{t('uploadedContracts')}</span><strong>{contracts.isPending ? '—' : withFiles}</strong><small>{t('uploadedContractsHint')}</small></article>
      <article><span><CalendarDays size={17}/>{t('contractEndDates')}</span><strong>{contracts.isPending ? '—' : allRows.filter(row => !!row.ends_on).length}</strong><small>{t('contractEndDatesHint')}</small></article>
    </section>

    <section className="admin-contract-register">
      <header><div><span className="eyebrow">{t('hr')}</span><h2>{t('employeeContractRecords')}</h2><p>{t('employeeContractRecordsHint')}</p></div>
        <div className="admin-contract-count">{t('recordsShown')}: {rows.length}</div></header>
      <div className="admin-contract-filters">
        <label><Search size={17}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder={t('searchContracts')} aria-label={t('searchContracts')}/></label>
        <select value={status} onChange={event => setStatus(event.target.value)} aria-label={t('contractStatusFilter')}>
          <option value="all">{t('allContractStatuses')}</option>
          {(['active','expired','terminated'] as const).map(value => <option value={value} key={value}>{t(`contractStatus_${value}`)}</option>)}
        </select>
      </div>

      {!!error && <ErrorNotice error={error}/>}
      {contracts.isPending ? <Loading/> : contracts.isError ? <ErrorNotice error={contracts.error} retry={() => void contracts.refetch()}/> : rows.length === 0 ?
        <div className="admin-contract-empty"><FileText size={27}/><strong>{search || status !== 'all' ? t('noContractsMatch') : t('noHRContracts')}</strong><p>{t('adminContractsEmptyHint')}</p></div> :
        <div className="admin-contract-table-wrap"><table><thead><tr><th>{t('contractEmployeeColumn')}</th><th>{t('departmentAndRole')}</th><th>{t('contractTitle')}</th><th>{t('contractType')}</th><th>{t('contractPeriod')}</th><th>{t('contractStatusHeader')}</th><th>{t('contractDocument')}</th><th>{t('contractActionsHeader')}</th></tr></thead><tbody>
          {rows.map(row => <tr key={row.id}>
            <td><strong>{row.employee_name}</strong><small>{t('employeeId')}: {row.staff_code || '—'}</small><small>{row.email || row.phone || '—'}</small></td>
            <td><strong>{row.department || '—'}</strong><small>{row.position || '—'}</small><small>{row.employment_type ? t(`employmentType_${row.employment_type}`) : '—'}</small></td>
            <td><strong>{row.title}</strong></td><td>{t(`contractType_${row.contract_type}`)}</td>
            <td>{formatBusinessDate(String(row.starts_on), language)}<small>{row.ends_on ? `${t('endDate')}: ${formatBusinessDate(String(row.ends_on), language)}` : t('noContractEndDate')}</small></td>
            <td><span className={`hr-status status-${row.status}`}>{t(`contractStatus_${row.status}`)}</span>{row.employee_status&&<small>{t(`employeeStatus_${row.employee_status}`)}</small>}</td>
            <td>{row.storage_path ? <span className="admin-contract-file"><FileText size={16}/><span>{t('signedContractPdf')}</span></span> : <span className="admin-contract-no-file">{t('noContractFile')}</span>}</td>
            <td><div className="admin-contract-actions"><DynamicButton type="button" disabled={!row.storage_path || busyId === Number(row.id)} title={t('previewAndPrintContract')} aria-label={t('previewAndPrintContract')} onClick={() => void openDocument(row)}><Eye size={16}/><Printer size={15}/></DynamicButton><DynamicButton type="button" disabled={!row.storage_path || busyId === Number(row.id)} title={t('downloadContract')} aria-label={t('downloadContract')} onClick={() => void downloadDocument(row)}><ArrowDownToLine size={17}/></DynamicButton></div></td>
          </tr>)}
        </tbody></table></div>}
      <footer><ShieldCheck size={16}/><span>{t('adminContractsPrivacyHint')}</span></footer>
    </section>
  </main>;
}
