import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Banknote, ClipboardList, CreditCard, ReceiptText, Wallet } from 'lucide-react';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';
import { nairobiDate, type Profile, type Row } from './lib/data';
import { rpc } from './lib/supabase';
import { formatMoney } from './lib/presentation';
import FinancePortal from './FinancePortal';
import Payroll from './Payroll';
import './cashier-workspace.css';

type CashierTab='overview'|'collect'|'receipts'|'travel_releases'|'payroll';
const items:Array<[CashierTab,string,typeof Wallet,string]>=[
 ['overview','cashierOverview',Wallet,'/finance/cashier'],
 ['collect','receivePayment',CreditCard,'/finance/cashier?tab=collect'],
 ['receipts','paymentHistory',ReceiptText,'/finance/cashier/receipts'],
 ['travel_releases','cashierTravelReleases',Banknote,'/finance/cashier/releases'],
 ['payroll','payrollDisbursements',Banknote,'/finance/cashier/payroll'],
];
export default function CashierWorkspace({scope,profile,initial='overview'}:{scope:string;profile:Profile;initial?:CashierTab|'releases'}){
 const {t,language}=usePreferences();const [tab,setTab]=useState<CashierTab>(initial==='releases'?'travel_releases':initial);const today=nairobiDate();
 type CollectionSummary={verified_total:string;pending_total:string;verified_count:number;pending_count:number;cash_verified_total:string;mpesa_verified_total:string};
 const collections=useQuery<{rows:Row[];total:number;summary:CollectionSummary}>({queryKey:[scope,'cashier-today',profile.id,today],enabled:tab==='overview',queryFn:()=>rpc<{rows:Row[];total:number;summary:CollectionSummary}>('finance_cashier_payment_register',{p_from:today,p_to:today,p_status:'',p_page:1}),retry:false,refetchInterval:60000});
 const summary=collections.data?.summary;
 return <main className="content cashier-workspace"><div className="page-heading"><div><span className="eyebrow">CHARM KENYA · CASHIER</span><h1>{t('cashierWorkspace')}</h1><p>{t('cashierWorkspaceIntro')}</p></div></div>
  <nav className="cashier-workspace-nav" aria-label={t('cashierWorkspace')}>
   {items.map(([key,label,Icon])=><DynamicButton key={key} type="button" className={tab===key?'active':''} aria-current={tab===key?'page':undefined} onClick={()=>setTab(key)}><Icon size={17}/>{t(label)}</DynamicButton>)}
  </nav>
  {tab==='overview'&&<section className="cashier-overview-grid">
   <article className="cashier-metric"><span><Wallet size={19}/></span><h2>{t('cashierVerifiedToday')}</h2><strong>{collections.isError?'—':collections.isPending?'…':formatMoney(summary?.verified_total,language)}</strong><small>{summary?.verified_count??0} {t('verifiedReceipts')}</small></article>
   <article className="cashier-metric"><span><ClipboardList size={19}/></span><h2>{t('cashierPendingToday')}</h2><strong>{collections.isError?'—':collections.isPending?'…':formatMoney(summary?.pending_total,language)}</strong><small>{summary?.pending_count??0} {t('pendingPayments')}</small></article>
   <article className="cashier-metric"><span><Banknote size={19}/></span><h2>{t('cashierCashToday')}</h2><strong>{collections.isError?'—':collections.isPending?'…':formatMoney(summary?.cash_verified_total,language)}</strong><small>{t('cashierVerifiedMethodHint')}</small></article>
   <article className="cashier-metric"><span><CreditCard size={19}/></span><h2>{t('cashierMpesaToday')}</h2><strong>{collections.isError?'—':collections.isPending?'…':formatMoney(summary?.mpesa_verified_total,language)}</strong><small>{t('cashierVerifiedMethodHint')}</small></article>
   <article><span><CreditCard size={19}/></span><h2>{t('receivePayment')}</h2><p>{t('cashierReceiveHint')}</p><DynamicButton className="primary" onClick={()=>setTab('collect')}>{t('recordCustomerPayment')}</DynamicButton></article>
   <article><span><ClipboardList size={19}/></span><h2>{t('paymentHistory')}</h2><p>{t('cashierHistoryHint')}</p><DynamicButton onClick={()=>setTab('receipts')}>{t('viewPaymentRegister')}</DynamicButton></article>
   <article><span><Banknote size={19}/></span><h2>{t('cashierTravelReleases')}</h2><p>{t('cashierTravelReleaseHint')}</p><DynamicButton className="primary" onClick={()=>setTab('travel_releases')}>{t('openTravelReleases')}</DynamicButton></article>
   <article><span><Banknote size={19}/></span><h2>{t('payrollDisbursements')}</h2><p>{t('cashierPayrollHint')}</p><DynamicButton onClick={()=>setTab('payroll')}>{t('openPayrollPayments')}</DynamicButton></article>
  </section>}
  {tab==='collect'&&<section className="cashier-panel"><header><div><h2>{t('receivePayment')}</h2><p>{t('cashierReceiveHint')}</p></div><Link to="/finance/cashier/receipts">{t('paymentHistory')}</Link></header><FinancePortal scope={scope} profile={profile} cashierPage="payments"/></section>}
  {tab==='receipts'&&<section className="cashier-panel"><header><div><h2>{t('paymentHistory')}</h2><p>{t('cashierHistoryHint')}</p></div><DynamicButton onClick={()=>setTab('collect')}>{t('recordCustomerPayment')}</DynamicButton></header><FinancePortal scope={scope} profile={profile} cashierPage="payments"/></section>}
  {tab==='travel_releases'&&<section className="cashier-panel"><header><div><h2>{t('cashierTravelReleases')}</h2><p>{t('cashierTravelReleaseHint')}</p></div></header><FinancePortal scope={scope} profile={profile} cashierPage="travel_releases"/></section>}
  {tab==='payroll'&&<section className="cashier-panel"><header><div><h2>{t('payrollDisbursements')}</h2><p>{t('cashierPayrollHint')}</p></div></header><Payroll scope={scope} profile={profile} mode="cashier"/></section>}
 </main>;
}
