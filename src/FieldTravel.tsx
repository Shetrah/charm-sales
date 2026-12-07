import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronDown, ChevronUp, Clock3, MapPin, Navigation, Plane, Plus, Receipt, Route, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { Dialog, ErrorNotice, Field, Loading, Status } from './components';
import { usePreferences } from './i18n';
import { rpc, supabase } from './lib/supabase';
import { databaseError } from './lib/errors';
import { nairobiDate, type Profile, type Row } from './lib/data';
import { businessDateInput, businessDateTimeInput, businessInputToInstant, formatBusinessDate, formatBusinessDateTime } from './lib/dates';
import { formatMoney } from './finance';
import { DynamicButton } from './DynamicButton';
import AdminLiveTracking from './AdminLiveTracking';

const ALL_TABS = ['overview','itineraries','requests','tripTracking','history'] as const;
type Tab = typeof ALL_TABS[number];
const TRANSPORT = ['walk','public','boda','car','company_vehicle','air','other'];
const ITEM_KINDS = ['transport','accommodation','other'];
const OPEN_PLAN = ['draft','planned','in_progress','partially_completed'];
const CLOSED_PLAN = ['completed','partially_completed','cancelled'];
const PENDING_REQUEST = ['pending','pending_approval'];
const APPROVED_REQUEST = ['approved','in_progress','completed'];
const WAITING = ['pending','pending_approval','finance_review'];
const amount = (value: unknown) => Number(value ?? 0) || 0;
const dateOnly = (value: string | null | undefined, language: 'en' | 'zh') => value ? formatBusinessDate(value, language) : '—';
const dateTime = (value: string | null | undefined, language: 'en' | 'zh') => value ? formatBusinessDateTime(value, language) : '—';
const employeeLabel = (person: Row | undefined, language: 'en' | 'zh') => `${language === 'zh' ? '员工编号' : 'Employee ID'} ${person?.employee_number || '—'}`;

type FieldData = {
 scope: string;
 profile: Profile;
 admin: boolean;
 plans: Row[];
 stops: Row[];
 requests: Row[];
 items: Row[];
 clients: Row[];
 users: Row[];
 actual: Map<string, number>;
};

export default function FieldTravel({scope,profile,initial='overview'}:{scope:string;profile:Profile;initial?:Tab}) {
 const {t,language}=usePreferences();const qc=useQueryClient();const admin=profile.role==='admin';const financeReviewer=profile.role==='finance_officer';const canReview=admin||financeReviewer;
 const [params,setParams]=useSearchParams();
 const requestedParam=params.get('tab');
 const requested:Tab|null=requestedParam==='approvals'?'requests':requestedParam==='plans'?'itineraries':(ALL_TABS as readonly string[]).includes(requestedParam??'')?requestedParam as Tab:null;
 const available:Tab[]=financeReviewer?['requests']:[...ALL_TABS];
 const tab:Tab=requested&&available.includes(requested)?requested:available.includes(initial)?initial:'overview';
 const setTab=(next:Tab)=>setParams(next==='overview'?{}:{tab:next},{replace:true});
 const [selectedPlan,setSelectedPlan]=useState<number|null>(null);const [selectedRequest,setSelectedRequest]=useState<number|null>(null);const [selectedVisitId,setSelectedVisitId]=useState<number|null>(null);
 const [itinerarySearch,setItinerarySearch]=useState('');const [itinerarySalesperson,setItinerarySalesperson]=useState('');const [itineraryStatus,setItineraryStatus]=useState('');const [itineraryDate,setItineraryDate]=useState('');const [trackingStatus,setTrackingStatus]=useState('');const [requestFilter,setRequestFilter]=useState('');
 const [editor,setEditor]=useState<{kind:'itinerary';id:number|null}|{kind:'request';id:number|null}|null>(null);
 const [decision,setDecision]=useState<{id:number;action:string}|null>(null);
 const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>();const [notice,setNotice]=useState('');

 const plans=useQuery({queryKey:[scope,'field','plans'],refetchInterval:30000,queryFn:async()=>{const {data,error}=await supabase!.from('plans').select('*').order('date',{ascending:false}).order('id',{ascending:false}).limit(1000);if(error)throw databaseError(error);return data as Row[];}});
 const stops=useQuery({queryKey:[scope,'field','stops'],refetchInterval:30000,queryFn:async()=>{const {data,error}=await supabase!.from('plan_stops').select('*').order('plan_id').order('sequence').limit(3000);if(error)throw databaseError(error);return data as Row[];}});
 const visits=useQuery({queryKey:[scope,'field','itinerary-visits'],enabled:tab==='itineraries'||tab==='tripTracking',refetchInterval:30000,queryFn:async()=>{const {data,error}=await supabase!.from('visits').select('id,salesperson_id,client_id,check_in_at,check_out_at,latitude,longitude,accuracy_m,outcome,notes,follow_up_date').order('check_in_at',{ascending:false}).limit(1000);if(error)throw databaseError(error);return (data??[]) as Row[];}});
 const requests=useQuery({queryKey:[scope,'field','requests'],queryFn:async()=>{const {data,error}=await supabase!.from('expenses').select('*').order('id',{ascending:false}).limit(400);if(error)throw databaseError(error);return data as Row[];}});
 const items=useQuery({queryKey:[scope,'field','items'],queryFn:async()=>{const {data,error}=await supabase!.from('travel_request_items').select('*').order('request_id').order('id').limit(1500);if(error)throw databaseError(error);return data as Row[];}});
 const clients=useQuery({queryKey:[scope,'field','clients'],queryFn:async()=>{const {data,error}=await supabase!.from('clients').select('id,name,salesperson_id').order('name').limit(500);if(error)throw databaseError(error);return data as Row[];}});
 const users=useQuery({queryKey:[scope,'field','users',admin?'admin-directory':'own-workspace'],queryFn:async()=>{if(!supabase)throw new Error('configuration');if(admin){const {data,error}=await supabase.from('team_directory').select('id,name,role,active,staff_code,email').order('name').limit(1000);if(error)throw databaseError(error);return (data??[]) as Row[];}const {data,error}=await supabase.from('users').select('id,name,role').order('name').limit(1000);if(error)throw databaseError(error);return (data??[]) as Row[];}});
 const employment=useQuery({queryKey:[scope,'field','employment-identity'],queryFn:async()=>await rpc<Row[]>('field_sales_employment_identity')??[]});
 const finance=useQuery({queryKey:[scope,'field','finance'],enabled:admin,retry:false,queryFn:async()=>{
  const [funding,payments]=await Promise.all([supabase!.from('finance_requests').select('id,source_expense_id'),supabase!.from('finance_disbursements').select('request_id,amount')]);
  if(funding.error)throw databaseError(funding.error);if(payments.error)throw databaseError(payments.error);
  const source=new Map<string,string>((funding.data??[]).filter(row=>row.source_expense_id!=null).map(row=>[String(row.id),String(row.source_expense_id)]));
  const totals=new Map<string,number>();
  for(const payment of payments.data??[]){const expense=source.get(String(payment.request_id));if(!expense)continue;totals.set(expense,(totals.get(expense)??0)+amount(payment.amount));}
  return totals;
 }});

 const loading=[plans,stops,requests,items,clients,users,employment].find(query=>query.isPending);
 const failure=[plans,stops,requests,items,clients,users,employment].find(query=>query.isError);
 const employmentByUser=new Map((employment.data??[]).map(row=>[String(row.source_user_id),row]));
 const fieldUsers=(users.data??[]).map(person=>({...person,employee_number:employmentByUser.get(String(person.id))?.employee_number??null}));
 const data:FieldData={scope,profile,admin,plans:plans.data??[],stops:stops.data??[],requests:requests.data??[],items:items.data??[],clients:clients.data??[],users:fieldUsers,actual:finance.data??new Map()};
 const {planById,requestById,clientById,userById,itemsByRequest}=useMemo(()=>{
  const planById=new Map<string,Row>(data.plans.map(row=>[String(row.id),row]));
  const requestById=new Map<string,Row>(data.requests.map(row=>[String(row.id),row]));
  const clientById=new Map<string,Row>(data.clients.map(row=>[String(row.id),row]));
  const userById=new Map<string,Row>(data.users.map(row=>[String(row.id),row]));
  const itemsByRequest=new Map<string,Row[]>();for(const item of data.items){const key=String(item.request_id);itemsByRequest.set(key,[...(itemsByRequest.get(key)??[]),item]);}
  return {planById,requestById,clientById,userById,itemsByRequest};
 },[data.plans,data.requests,data.clients,data.users,data.items]);

 const visitsById=new Map((visits.data??[]).map(visit=>[String(visit.id),visit]));
 const itineraryRows=data.plans.filter(plan=>{
  if(itinerarySalesperson&&String(plan.salesperson_id)!==itinerarySalesperson)return false;
  if(tab==='itineraries'&&itineraryStatus&&plan.status!==itineraryStatus)return false;
  if(itineraryDate&&plan.date!==itineraryDate)return false;
  const owner=userById.get(String(plan.salesperson_id));
  const needle=itinerarySearch.trim().toLowerCase();
  return !needle||[owner?.name,owner?.employee_number,owner?.staff_code,owner?.email,plan.title,plan.start_location].some(value=>String(value??'').toLowerCase().includes(needle));
 });

 const stopsByPlan=useMemo(()=>{const map=new Map<string,Row[]>();for(const stop of data.stops){const key=String(stop.plan_id);map.set(key,[...(map.get(key)??[]),stop]);}return map;},[data.stops]);
 const stopByVisitId=new Map(data.stops.filter(stop=>stop.visit_id!=null).map(stop=>[String(stop.visit_id),stop]));
 const visitRows=(visits.data??[]).filter(visit=>{
  if(itinerarySalesperson&&String(visit.salesperson_id)!==itinerarySalesperson)return false;
  if(itineraryDate&&String(visit.check_in_at??'').slice(0,10)!==itineraryDate)return false;
  if(trackingStatus==='checked_out'&&!visit.check_out_at)return false;
  if(trackingStatus==='in_progress'&&visit.check_out_at)return false;
  const needle=itinerarySearch.trim().toLowerCase();
  return !needle||[userById.get(String(visit.salesperson_id))?.name,userById.get(String(visit.salesperson_id))?.staff_code,clientById.get(String(visit.client_id))?.name,visit.outcome].some(value=>String(value??'').toLowerCase().includes(needle));
 });
 const mappedVisitRows=visitRows.filter(visit=>Number.isFinite(Number(visit.latitude))&&Number.isFinite(Number(visit.longitude))&&visit.latitude!=null&&visit.longitude!=null);
 const trackingMapVisit=mappedVisitRows.find(visit=>Number(visit.id)===selectedVisitId)??mappedVisitRows[0];
 const trackingMapBox=trackingMapVisit?`${Number(trackingMapVisit.longitude)-.004},${Number(trackingMapVisit.latitude)-.0025},${Number(trackingMapVisit.longitude)+.004},${Number(trackingMapVisit.latitude)+.0025}`:null;
 const trackingMapMarkers=trackingMapVisit?`marker=${Number(trackingMapVisit.latitude)},${Number(trackingMapVisit.longitude)}`:'';
 const trackingMapHref=trackingMapVisit?`https://www.openstreetmap.org/?mlat=${Number(trackingMapVisit.latitude)}&mlon=${Number(trackingMapVisit.longitude)}#map=16/${Number(trackingMapVisit.latitude)}/${Number(trackingMapVisit.longitude)}`:'#';
 const trackingDirectionsHref=trackingMapVisit?`https://www.google.com/maps/dir/?api=1&destination=${Number(trackingMapVisit.latitude)},${Number(trackingMapVisit.longitude)}`:'#';
 const focusVisit=(visit:Row,scrollToMap=false)=>{setSelectedVisitId(Number(visit.id));if(scrollToMap)window.setTimeout(()=>document.getElementById('trip-tracking-map')?.scrollIntoView({behavior:'smooth',block:'center'}),0);};
 const linkedTrackedVisits=visitRows.filter(visit=>stopByVisitId.has(String(visit.id))).length;
 const activeTrackedVisits=visitRows.filter(visit=>!visit.check_out_at).length;
 const plansByRequest=useMemo(()=>{const map=new Map<string,Row[]>();for(const plan of data.plans){if(plan.travel_request_id==null)continue;const key=String(plan.travel_request_id);map.set(key,[...(map.get(key)??[]),plan]);}return map;},[data.plans]);

 const refresh=async(message:string)=>{setEditor(null);setDecision(null);await qc.invalidateQueries({queryKey:[scope,'field']});setNotice(t(message));setTimeout(()=>setNotice(''),4500);};
 async function run(action:()=>Promise<unknown>,message:string){setBusy(true);setError(undefined);try{await action();await refresh(message);}catch(next){setError(next);}finally{setBusy(false);}}

 const today=nairobiDate();
 const activeStops=data.stops.filter(stop=>stop.status!=='cancelled');
 const todayPlans=data.plans.filter(plan=>plan.date===today&&OPEN_PLAN.includes(plan.status));
 const todayStops=activeStops.filter(stop=>planById.get(String(stop.plan_id))?.date===today);
 const pending=data.requests.filter(request=>WAITING.includes(request.status));
 const returned=data.requests.filter(request=>['returned','rejected'].includes(request.status));
 const upcoming=data.plans.filter(plan=>plan.date>=today&&['planned','in_progress','partially_completed'].includes(plan.status));
 const approvedTrips=data.requests.filter(request=>['approved','in_progress'].includes(request.status)&&(!request.return_at||request.return_at>=new Date().toISOString()));
 const completedStops=activeStops.filter(stop=>stop.visit_id!=null).length;
 const plannedStops=activeStops.length;
 const estimatedTotal=data.requests.filter(request=>request.status!=='draft').reduce((sum,row)=>sum+amount(row.total_estimated),0);
 const approvedTotal=data.requests.filter(request=>APPROVED_REQUEST.includes(request.status)).reduce((sum,row)=>sum+amount(row.total_estimated),0);
 const actualTotal=[...data.actual.values()].reduce((sum,value)=>sum+value,0);
 const recent=[...data.plans.map(row=>({kind:'itinerary' as const,row})),...data.requests.map(row=>({kind:'request' as const,row}))].sort((a,b)=>new Date(b.row.updated_at??b.row.created_at).getTime()-new Date(a.row.updated_at??a.row.created_at).getTime()).slice(0,8);

 const heading:Record<Tab,string>={overview:'field',itineraries:'itinerary',requests:'expenses',tripTracking:'tripTracking',history:'fieldHistory'};
 const intro:Record<Tab,string>={overview:'overviewIntro',itineraries:'plansIntro',requests:'requestsIntro',tripTracking:'tripTrackingIntro',history:'historyIntro'};
 const requestRows=data.requests.filter(request=>!requestFilter||request.status===requestFilter||(requestFilter==='needs_review'&&(PENDING_REQUEST.includes(request.status)||request.status==='finance_review')));
 const adminFieldFilters=(mode:'itineraries'|'tripTracking')=>admin&&<div className="itinerary-tracking-toolbar">
  <label className="itinerary-tracking-search"><Search size={17}/><input value={itinerarySearch} onChange={event=>setItinerarySearch(event.target.value)} placeholder={t('searchSalespeople')} aria-label={t('searchSalespeople')}/></label>
  <select value={itinerarySalesperson} onChange={event=>setItinerarySalesperson(event.target.value)} aria-label={t('filterBySalesperson')}><option value="">{t('allSalespeople')}</option>{data.users.filter(person=>person.role==='salesperson').map(person=><option key={person.id} value={person.id}>{person.name} · {employeeLabel(person,language)}{person.active===false?` · ${t('inactive')}`:''}</option>)}</select>
  {mode==='itineraries'&&<select value={itineraryStatus} onChange={event=>setItineraryStatus(event.target.value)} aria-label={t('filterByPlanStatus')}><option value="">{t('allPlanStatuses')}</option>{['draft','planned','in_progress','partially_completed','completed','cancelled'].map(value=><option key={value} value={value}>{t(value)}</option>)}</select>}
  {mode==='tripTracking'&&<select value={trackingStatus} onChange={event=>setTrackingStatus(event.target.value)} aria-label={t('filterByVisitStatus')}><option value="">{t('allVisitStatuses')}</option><option value="in_progress">{t('visitInProgress')}</option><option value="checked_out">{t('visitCheckedOut')}</option></select>}
  <label className="itinerary-tracking-date"><span>{t('date')}</span><input type="date" value={itineraryDate} onChange={event=>setItineraryDate(event.target.value)}/></label>
  {(itinerarySearch||itinerarySalesperson||itineraryStatus||itineraryDate||trackingStatus)&&<DynamicButton type="button" className="text-button" onClick={()=>{setItinerarySearch('');setItinerarySalesperson('');setItineraryStatus('');setTrackingStatus('');setItineraryDate('');}}>{t('clearFilters')}</DynamicButton>}
 </div>;
 return <main className="content field-travel">
  <div className="page-heading"><div><span className="eyebrow">CHARM KENYA · {t('businessTimeZone')}</span><h1>{t(heading[tab])}</h1><p>{t(intro[tab])}</p></div>{tab==='itineraries'&&profile.role==='salesperson'&&<DynamicButton className="primary" onClick={()=>setEditor({kind:'itinerary',id:null})}><Plus size={18}/>{t('newItinerary')}</DynamicButton>}{tab==='requests'&&profile.role==='salesperson'&&<DynamicButton className="primary" onClick={()=>setEditor({kind:'request',id:null})}><Plus size={18}/>{t('newTravelRequest')}</DynamicButton>}</div>
   {!admin&&<nav className="field-tabs" role="tablist" aria-label={t('field')}>
   {available.map(value=><DynamicButton type="button" role="tab" aria-selected={tab===value} key={value} className={tab===value?'active':''} onClick={()=>setTab(value)}>{value==='overview'?<MapPin size={16}/>:value==='itineraries'?<Route size={16}/>:value==='requests'?<Receipt size={16}/>:value==='tripTracking'?<MapPin size={16}/>:<Clock3 size={16}/>}<span>{t(value==='overview'?'fieldOverview':value==='itineraries'?'fieldItineraries':value==='requests'?'fieldRequests':value==='tripTracking'?'tripTracking':'fieldHistory')}</span>{value==='requests'&&canReview&&pending.length>0&&<em>{pending.length}</em>}</DynamicButton>)}
   </nav>}
  <p className="field-timezone"><Clock3 size={14}/>{t('timeZoneNote')}</p>
  {!!notice&&<div className="notice" role="status">{notice}</div>}{!!error&&<ErrorNotice error={error} retry={()=>setError(undefined)}/>}
  {loading?<Loading/>:failure?<ErrorNotice error={failure.error} retry={()=>{loadingQuery(failure);}}/>:<>
   {tab==='overview'&&<section className="field-overview">
    <div className="field-cards">
     <DynamicButton type="button" className="card field-card" onClick={()=>setTab('itineraries')}><span className="eyebrow">{t('todayPlanned')}</span><strong>{todayStops.length}</strong><small>{todayPlans.length} {t('fieldItineraries').toLowerCase()} · {today}</small><MapPin size={19}/></DynamicButton>
     <DynamicButton type="button" className="card field-card" onClick={()=>setTab('history')}><span className="eyebrow">{t('completedVisits')}</span><strong>{completedStops}/{plannedStops}</strong><small>{t('completionRate')}: {plannedStops?Math.round(completedStops/plannedStops*100):0}%</small><CheckCircle2 size={19}/></DynamicButton>
     <DynamicButton type="button" className="card field-card" onClick={()=>{setRequestFilter('needs_review');setTab('requests');}}><span className="eyebrow">{t('pendingApprovals')}</span><strong>{pending.length}</strong><small>{data.requests.filter(row=>row.status==='finance_review').length} {t('awaitingFinance')}</small><ShieldCheck size={19}/></DynamicButton>
     <DynamicButton type="button" className="card field-card" onClick={()=>setTab('requests')}><span className="eyebrow">{t('approvedUpcoming')}</span><strong>{approvedTrips.length}</strong><small>{t('estimatedCost')}: {formatMoney(approvedTotal,language)}</small><Plane size={19}/></DynamicButton>
    </div>
    {returned.length>0&&<div className="notice field-action-note"><strong>{t('returnedNeedingAction')}</strong><span>{returned.slice(0,3).map(row=>`#${row.id} ${row.destination??''}`).join(' · ')}</span><DynamicButton type="button" className="text-button" onClick={()=>setTab('requests')}>{t('openRequest')}</DynamicButton></div>}
    <div className="field-columns">
     <section className="card field-list-card"><header><h2>{t('upcomingItineraries')}</h2><DynamicButton type="button" className="text-button" onClick={()=>setTab('itineraries')}>{t('fieldItineraries')}</DynamicButton></header>{upcoming.length===0?<p className="field-empty">{t('noItineraries')}</p>:<div className="field-rows">{upcoming.slice(0,6).map(plan=>{const stopsFor=stopsByPlan.get(String(plan.id))??[];const active=stopsFor.filter(stop=>stop.status!=='cancelled');return <DynamicButton type="button" className="field-row" key={plan.id} onClick={()=>setSelectedPlan(Number(plan.id))}><div><strong>{plan.title||`#${plan.id}`}</strong><span>{dateOnly(plan.date,language)} · {plan.start_location||t('notSpecified')} · {active.filter(stop=>stop.visit_id!=null).length}/{active.length} {t('completedVisits').toLowerCase()}</span></div><Status value={plan.status}/></DynamicButton>;})}</div>}</section>
     <section className="card field-list-card"><header><h2>{t('recentActivity')}</h2><span className="small-label">{t('businessTimeZone')}</span></header>{recent.length===0?<p className="field-empty">{t('noActivity')}</p>:<div className="field-rows">{recent.map(entry=><DynamicButton type="button" className="field-row" key={`${entry.kind}-${entry.row.id}`} onClick={()=>entry.kind==='itinerary'?setSelectedPlan(Number(entry.row.id)):setSelectedRequest(Number(entry.row.id))}><div><strong>{entry.kind==='itinerary'?entry.row.title||`#${entry.row.id}`:entry.row.purpose||`#${entry.row.id}`}</strong><span>{entry.kind==='itinerary'?`${t('fieldItineraries')} · ${dateOnly(entry.row.date,language)}`:`${t('travelRequest')} · ${entry.row.origin??''} → ${entry.row.destination??''}`} · {dateTime(entry.row.updated_at??entry.row.created_at,language)}</span></div><Status value={entry.row.status}/></DynamicButton>)}</div>}</section>
    </div>
    <section className="card field-list-card"><header><h2>{t('estimatedVsActual')}</h2><span className="small-label">{t('businessTimeZone')}</span></header><div className="field-money"><div><span>{t('estimatedCost')}</span><strong>{formatMoney(estimatedTotal,language)}</strong></div><div><span>{t('approvedCost')}</span><strong>{formatMoney(approvedTotal,language)}</strong></div>{admin&&<div><span>{t('actualCost')}</span><strong>{formatMoney(actualTotal,language)}</strong></div>}</div><p className="field-note">{t('actualCostHint')}</p></section>
     </section>}

   {tab==='itineraries'&&<section className="card field-list-card">
    {adminFieldFilters('itineraries')}
    {visits.isError&&admin&&<ErrorNotice error={visits.error} retry={()=>void visits.refetch()}/>}
    {itineraryRows.length===0?<div className="state"><Route size={34}/><h3>{t('noItineraries')}</h3><p>{data.plans.length===0?t('itinerariesIntro'):t('noPlansMatchFilters')}</p>{data.plans.length===0&&profile.role==='salesperson'&&<DynamicButton className="primary" onClick={()=>setEditor({kind:'itinerary',id:null})}>{t('newItinerary')}</DynamicButton>}</div>:<div className="field-records">{itineraryRows.map(plan=>{const stopsFor=(stopsByPlan.get(String(plan.id))??[]).filter(stop=>stop.status!=='cancelled');const done=stopsFor.filter(stop=>stop.visit_id!=null).length;const request=plan.travel_request_id?requestById.get(String(plan.travel_request_id)):undefined;const person=userById.get(String(plan.salesperson_id));const owner=person?.name??`#${plan.salesperson_id}`;return <article className="field-record itinerary-tracking-record" key={plan.id}>
     <header><div><span className="eyebrow">{dateOnly(plan.date,language)} · {owner} · {employeeLabel(person,language)}</span><h3>{plan.title||`${t('itineraryTitle')} #${plan.id}`}</h3></div><Status value={plan.status}/></header>
     <div className="field-meta"><span><MapPin size={14}/>{plan.start_location||t('notSpecified')}</span><span><Route size={14}/>{TRANSPORT.includes(plan.transport_mode)?t(plan.transport_mode):t('notSpecified')}</span><span><Clock3 size={14}/>{plan.expected_duration_minutes?`${plan.expected_duration_minutes} min`:t('notSpecified')}</span></div>
     <div className="field-progress"><span>{t('plannedVisits')} <strong>{stopsFor.length}</strong></span><span>{t('completedVisits')} <strong>{done}</strong></span><span>{t('outstandingVisits')} <strong>{stopsFor.length-done}</strong></span><span>{t('linkedTravelRequest')} <strong>{request?`#${request.id} · ${t(request.status)}`:'—'}</strong></span></div>
      <div className="itinerary-stop-list"><h4>{t('plannedAndCompletedVisits')}</h4>{stopsFor.length===0?<p className="field-empty">{t('noPlannedVisits')}</p>:stopsFor.map((stop,index)=>{const client=clientById.get(String(stop.client_id));const visit=stop.visit_id?visitsById.get(String(stop.visit_id)):undefined;return <div className="itinerary-stop-row" key={stop.id}><span className="itinerary-stop-number">{index+1}</span><div className="itinerary-stop-main"><strong>{client?.name??`${t('customer')} #${stop.client_id}`}</strong><small>{stop.objective||stop.notes||t('noVisitNotes')}</small></div><div className="itinerary-stop-actual">{visit?<><strong>{dateTime(visit.check_in_at,language)}</strong><small>{visit.check_out_at?`${t('visitCheckedOut')} · ${dateTime(visit.check_out_at,language)}`:t('visitInProgress')}{visit.outcome?` · ${t(visit.outcome)}`:''}</small></>:<small>{stop.appointment_at?dateTime(stop.appointment_at,language):t('visitNotStarted')}</small>}</div><Status value={visit?'completed':stop.status}/></div>;})}</div>
     <div className="field-record-actions"><DynamicButton type="button" onClick={()=>setSelectedPlan(Number(plan.id))}>{t('openItinerary')}</DynamicButton>{(OPEN_PLAN.includes(plan.status)&&(admin||plan.salesperson_id===profile.id))&&<DynamicButton type="button" onClick={()=>setEditor({kind:'itinerary',id:Number(plan.id)})}>{t('editItinerary')}</DynamicButton>}{request&&<DynamicButton type="button" onClick={()=>setSelectedRequest(Number(request.id))}>{t('openRequest')}</DynamicButton>}</div>
     </article>;})}</div>}
    </section>}

   {tab==='tripTracking'&&<section className="card field-list-card">
    {adminFieldFilters('tripTracking')}
    {admin&&<AdminLiveTracking scope={scope} profile={profile}/>}
    <div className="trip-tracking-summary"><article><span>{t('trackedVisitCount')}</span><strong>{visitRows.length}</strong></article><article><span>{t('mappedVisits')}</span><strong>{mappedVisitRows.length}</strong></article><article><span>{t('linkedToPlanCount')}</span><strong>{linkedTrackedVisits}</strong></article><article><span>{t('activeVisitCount')}</span><strong>{activeTrackedVisits}</strong></article></div>
    {trackingMapBox?<section id="trip-tracking-map" className="card visits-map-workspace"><div className="visits-map-heading"><div><span className="eyebrow">{t('tripTracking')}</span><h2>{t('visitLocationsMap')}</h2><p>{trackingMapVisit?`${clientById.get(String(trackingMapVisit.client_id))?.name??`${t('customer')} #${trackingMapVisit.client_id}`} · ${userById.get(String(trackingMapVisit.salesperson_id))?.name??`#${trackingMapVisit.salesperson_id}`} · ${dateTime(trackingMapVisit.check_in_at,language)}`:t('mapShowsPlanLink')}</p></div><span className="visits-map-count"><MapPin size={16}/>{mappedVisitRows.length} {t('mappedVisits')}</span></div><div className="visits-map-layout"><div className="visits-map-canvas"><iframe title={t('visitLocationsMap')} loading="lazy" referrerPolicy="no-referrer" src={`https://www.openstreetmap.org/export/embed.html?bbox=${trackingMapBox}&layer=mapnik&${trackingMapMarkers}`}/><div className="visits-map-actions"><a className="visits-map-expand" href={trackingMapHref} target="_blank" rel="noreferrer">{t('openFullMap')}</a><a className="visits-map-directions" href={trackingDirectionsHref} target="_blank" rel="noreferrer"><Navigation size={15}/>{t('directions')}</a></div><span className="visits-map-caption"><MapPin size={14}/>{t('mapVisitLocations')}</span></div><div className="visits-map-visit-list"><div className="visits-map-list-head"><strong>{t('mappedVisits')}</strong><small>{mappedVisitRows.length} locations · {t('selectVisitMapHint')}</small></div>{mappedVisitRows.slice(0,12).map((visit,index)=>{const stop=stopByVisitId.get(String(visit.id));const plan=stop?planById.get(String(stop.plan_id)):undefined;const selected=Number(visit.id)===Number(trackingMapVisit?.id);return <button type="button" className={`visits-map-visit${selected?' is-selected':''}`} key={visit.id} aria-pressed={selected} onClick={()=>focusVisit(visit)}><span className={`visits-map-pin pin-${index%5}`}><MapPin size={15}/></span><span className="visits-map-visit-copy"><strong>{clientById.get(String(visit.client_id))?.name??`${t('customer')} #${visit.client_id}`}</strong><small>{userById.get(String(visit.salesperson_id))?.name??`#${visit.salesperson_id}`} · {dateTime(visit.check_in_at,language)}</small><small>{plan&&stop?`${t('fieldPlans')}: ${plan.title||`#${plan.id}`} · ${t('stopNumber')} ${stop.sequence}`:t('visitsOutsideWorkPlans')}</small></span><MapPin size={15}/></button>;})}</div></div></section>:<section id="trip-tracking-map" className="card visits-map-workspace"><div className="visits-map-heading"><div><span className="eyebrow">{t('tripTracking')}</span><h2>{t('visitLocationsMap')}</h2><p>{t('noMappedVisitsHint')}</p></div></div><div className="visits-map-layout"><div className="visits-map-canvas"><div className="visits-map-empty"><MapPin size={34}/><strong>{t('noMappedVisits')}</strong><span>{t('noMappedVisitsHint')}</span></div></div><div className="visits-map-visit-list"><div className="visits-map-list-head"><strong>{t('linkedToPlanCount')}</strong><small>{linkedTrackedVisits}</small></div><p className="visits-map-list-empty">{t('mapShowsPlanLink')}</p></div></div></section>}
    {visits.isPending?<Loading/>:visits.isError?<ErrorNotice error={visits.error} retry={()=>void visits.refetch()}/>:visitRows.length===0?<div className="state"><MapPin size={32}/><h3>{t('noVisitsForFilters')}</h3><p>{t('tripTrackingIntro')}</p></div>:<section className="trip-tracking-records"><header className="trip-tracking-records-head"><div><span className="eyebrow">{t('tripTracking')}</span><h2>{t('recordedSalesVisits')}</h2><p>{t('selectVisitToFocus')}</p></div><span>{visitRows.length} visits</span></header><div className="trip-tracking-list">{visitRows.map((visit,index)=>{const stop=stopByVisitId.get(String(visit.id));const plan=stop?planById.get(String(stop.plan_id)):undefined;const owner=userById.get(String(visit.salesperson_id))?.name??`#${visit.salesperson_id}`;const client=clientById.get(String(visit.client_id));const hasLocation=visit.latitude!=null&&visit.longitude!=null&&Number.isFinite(Number(visit.latitude))&&Number.isFinite(Number(visit.longitude));const selected=Number(visit.id)===Number(trackingMapVisit?.id);const directions=hasLocation?`https://www.google.com/maps/dir/?api=1&destination=${Number(visit.latitude)},${Number(visit.longitude)}`:null;return <article className={`trip-tracking-row${selected?' is-selected':''}`} key={visit.id}><span className="trip-tracking-index">{String(index+1).padStart(2,'0')}</span><div className="trip-tracking-main"><strong>{client?.name??`${t('customer')} #${visit.client_id}`}</strong><small>{owner} · {dateTime(visit.check_in_at,language)}</small></div><div className="trip-tracking-plan">{plan&&stop?<><strong>{plan.title||`${t('fieldPlans')} #${plan.id}`}</strong><small>{dateOnly(plan.date,language)} · {t('stopNumber')} {stop.sequence}</small></>:<><strong>{t('visitsOutsideWorkPlans')}</strong><small>{t('noMatchingPlannedStop')}</small></>}</div><div className="trip-tracking-times"><strong className={visit.check_out_at?'is-ended':'is-active'}>{visit.check_out_at?t('visitCheckedOut'):t('visitInProgress')}</strong><small>{visit.check_out_at?dateTime(visit.check_out_at,language):t('visitNotStarted')}</small></div><div className="trip-tracking-actions">{hasLocation&&<DynamicButton type="button" className={selected?'primary':'trip-tracking-map-button'} onClick={()=>focusVisit(visit,true)}><MapPin size={14}/>{t('showOnMap')}</DynamicButton>}{directions&&<a href={directions} target="_blank" rel="noreferrer"><Navigation size={14}/>{t('directions')}</a>}</div></article>;})}</div></section>}
   </section>}

   {tab==='requests'&&<>
    <section className="card field-list-card"><header><h2>{t('fieldRequests')}</h2><select value={requestFilter} onChange={event=>setRequestFilter(event.target.value)} aria-label={t('filterRequests')}><option value="">{t('allTravelRequests')}</option><option value="needs_review">{t('pendingApprovals')}</option>{['draft','pending','finance_review','approved','returned','rejected','in_progress','completed','cancelled'].map(value=><option key={value} value={value}>{t(value)}</option>)}</select></header>
    {requestRows.length===0?<div className="state"><Receipt size={34}/><h3>{data.requests.length===0?t('noRequests'):t('noRequestsForFilter')}</h3><p>{t('requestsIntro')}</p>{data.requests.length===0&&profile.role==='salesperson'&&<DynamicButton className="primary" onClick={()=>setEditor({kind:'request',id:null})}>{t('newTravelRequest')}</DynamicButton>}</div>:<div className="field-records">{requestRows.map(request=>{const lines=itemsByRequest.get(String(request.id))??[];const linked=plansByRequest.get(String(request.id))??[];const person=userById.get(String(request.salesperson_id));const owner=person?.name??`#${request.salesperson_id}`;const editable=['draft','returned','pending'].includes(request.status)&&request.salesperson_id===profile.id;return <article className="field-record" key={request.id}>
     <header><div><span className="eyebrow">#{request.id} · {owner} · {employeeLabel(person,language)} · {dateOnly(request.date,language)}</span><h3>{request.purpose||t('travelRequest')}</h3></div><Status value={request.status}/></header>
     <div className="field-route"><strong>{request.origin||'—'}</strong><span>→</span><strong>{request.destination||'—'}</strong></div>
     <div className="field-meta"><span><Clock3 size={14}/>{dateTime(request.depart_at,language)}</span><span><Clock3 size={14}/>{dateTime(request.return_at,language)}</span>{request.advance_required&&<span><Receipt size={14}/>{t('advanceRequired')}</span>}</div>
     <div className="field-progress"><span>{t('totalEstimated')} <strong>{formatMoney(request.total_estimated,language)}</strong></span><span>{t('requestItems')} <strong>{lines.length}</strong></span><span>{t('linkedItineraries')} <strong>{linked.length}</strong></span></div>{linked.length>0&&<div className="field-links read">{linked.map(plan=><span key={plan.id}>{plan.title||`#${plan.id}`} · #{plan.id} · {dateOnly(plan.date,language)}</span>)}</div>}
     {request.decision_reason&&<p className="field-rejection">{t('decisionReason')}: {request.decision_reason}</p>}
     <div className="field-record-actions"><DynamicButton type="button" onClick={()=>setSelectedRequest(Number(request.id))}>{t('openRequest')}</DynamicButton>{editable&&<DynamicButton type="button" onClick={()=>setEditor({kind:'request',id:Number(request.id)})}>{t('editTravelRequest')}</DynamicButton>}{editable&&request.status!=='pending'&&<DynamicButton type="button" disabled={busy} onClick={()=>run(()=>rpc('submit_travel_request',{p_id:request.id}),'requestSubmitted')}>{t('submitRequest')}</DynamicButton>}{canReview&&(PENDING_REQUEST.includes(request.status)||request.status==='finance_review')&&<DynamicButton type="button" className="primary" onClick={()=>setDecision({id:Number(request.id),action:financeReviewer||request.status==='finance_review'?'finance-approve':'approve'})}>{request.status==='finance_review'?t('financeApprove'):t('approve')}</DynamicButton>}{canReview&&(PENDING_REQUEST.includes(request.status)||request.status==='finance_review')&&<DynamicButton type="button" onClick={()=>setDecision({id:Number(request.id),action:financeReviewer||request.status==='finance_review'?'finance-reject':'return'})}>{request.status==='finance_review'?t('financeReject'):t('returnRequest')}</DynamicButton>}</div>
    </article>;})}</div>}
    </section></>}


   {tab==='history'&&<div className="field-columns">
    <section className="card field-list-card"><header><h2>{t('historyItineraries')}</h2></header>{data.plans.filter(plan=>CLOSED_PLAN.includes(plan.status)).length===0?<p className="field-empty">{t('noHistory')}</p>:<div className="field-rows">{data.plans.filter(plan=>CLOSED_PLAN.includes(plan.status)).map(plan=>{const stopsFor=(stopsByPlan.get(String(plan.id))??[]).filter(stop=>stop.status!=='cancelled');return <DynamicButton type="button" className="field-row" key={plan.id} onClick={()=>setSelectedPlan(Number(plan.id))}><div><strong>{plan.title||`#${plan.id}`}</strong><span>{dateOnly(plan.date,language)} · {stopsFor.filter(stop=>stop.visit_id!=null).length}/{stopsFor.length} {t('completedVisits').toLowerCase()}</span></div><Status value={plan.status}/></DynamicButton>;})}</div>}</section>
    <section className="card field-list-card"><header><h2>{t('historyRequests')}</h2></header>{data.requests.filter(request=>['completed','cancelled','rejected'].includes(request.status)).length===0?<p className="field-empty">{t('noHistory')}</p>:<div className="field-rows">{data.requests.filter(request=>['completed','cancelled','rejected'].includes(request.status)).map(request=><DynamicButton type="button" className="field-row" key={request.id} onClick={()=>setSelectedRequest(Number(request.id))}><div><strong>{request.purpose||`#${request.id}`}</strong><span>{request.origin} → {request.destination} · {formatMoney(request.total_estimated,language)} · {dateTime(request.decided_at,language)}</span></div><Status value={request.status}/></DynamicButton>)}</div>}</section>
   </div>}
  </>}
  {editor?.kind==='itinerary'&&<ItineraryEditor scope={scope} profile={profile} person={userById.get(String(editor.id?planById.get(String(editor.id))?.salesperson_id:profile.id))} plan={editor.id?planById.get(String(editor.id))??null:null} planStops={editor.id?(stopsByPlan.get(String(editor.id))??[]).filter(stop=>stop.status!=='cancelled'):[]} clients={data.clients} onClose={()=>setEditor(null)} onSaved={refresh}/>}
  {editor?.kind==='request'&&<RequestEditor scope={scope} profile={profile} person={userById.get(String(editor.id?requestById.get(String(editor.id))?.salesperson_id:profile.id))} request={editor.id?requestById.get(String(editor.id))??null:null} items={editor.id?itemsByRequest.get(String(editor.id))??[]:[]} plans={data.plans} clients={data.clients} onClose={()=>setEditor(null)} onSaved={refresh}/>}
  {selectedPlan!=null&&planById.get(String(selectedPlan))&&<ItineraryDetail plan={planById.get(String(selectedPlan))!} person={userById.get(String(planById.get(String(selectedPlan))!.salesperson_id))} stops={stopsByPlan.get(String(selectedPlan))??[]} request={planById.get(String(selectedPlan))!.travel_request_id?requestById.get(String(planById.get(String(selectedPlan))!.travel_request_id))??null:null} clientById={clientById} profile={profile} admin={admin} busy={busy} onClose={()=>setSelectedPlan(null)} onEdit={()=>{setEditor({kind:'itinerary',id:selectedPlan});setSelectedPlan(null);}} onOpenRequest={id=>{setSelectedPlan(null);setSelectedRequest(id);}} onRun={run}/>}
  {selectedRequest!=null&&requestById.get(String(selectedRequest))&&<RequestDetail scope={scope} request={requestById.get(String(selectedRequest))!} person={userById.get(String(requestById.get(String(selectedRequest))!.salesperson_id))} items={itemsByRequest.get(String(selectedRequest))??[]} plans={plansByRequest.get(String(selectedRequest))??[]} client={clientById.get(String(requestById.get(String(selectedRequest))!.client_id))} profile={profile} admin={canReview} busy={busy} onClose={()=>setSelectedRequest(null)} onEdit={()=>{setEditor({kind:'request',id:selectedRequest});setSelectedRequest(null);}} onDecide={action=>setDecision({id:selectedRequest!,action})} onRun={run}/>}
  {decision&&requestById.get(String(decision.id))&&<DecisionDialog request={requestById.get(String(decision.id))!} action={decision.action} onClose={()=>setDecision(null)} onSaved={refresh}/>}
 </main>;
}

function loadingQuery(query:{refetch:()=>unknown}){void query.refetch();}

function PolicyEditor({policy,onSaved}:{policy:Row|null;onSaved:()=>void}){
 const {t}=usePreferences();const [value,setValue]=useState(policy?.finance_review_threshold!=null?String(policy.finance_review_threshold):'');const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>();
 return <form className="field-policy" noValidate onSubmit={async event=>{event.preventDefault();setBusy(true);setError(undefined);try{await rpc('save_travel_policy',{p_threshold:value.trim()===''?null:Number(value)});onSaved();}catch(next){setError(next);}finally{setBusy(false);}}}>
  <Field label="financeReviewThreshold"><input type="number" min="0" step="0.01" value={value} onChange={event=>setValue(event.target.value)} placeholder={t('notSpecified')}/></Field>
  <p className="field-note">{t('financeReviewThresholdHint')}</p>{!!error&&<ErrorNotice error={error}/>}<DynamicButton className="primary" disabled={busy}>{t('savePolicy')}</DynamicButton>
 </form>;
}

type StopDraft={id?:number;client_id:string;appointment_at:string;objective:string;expected_duration_minutes:string;notes:string};

function ItineraryEditor({scope,profile,person,plan,planStops,clients,onClose,onSaved}:{scope:string;profile:Profile;person?:Row;plan:Row|null;planStops:Row[];clients:Row[];onClose:()=>void;onSaved:(message:string)=>void}){
 const {t,language}=usePreferences();const [v,set]=useState({title:plan?.title??'',date:plan?.date??nairobiDate(),start_location:plan?.start_location??'',transport_mode:plan?.transport_mode??'',expected_duration_minutes:plan?.expected_duration_minutes?String(plan.expected_duration_minutes):'',notes:plan?.notes??''});
 const [stops,setStops]=useState<StopDraft[]>(()=>planStops.map(stop=>({id:Number(stop.id),client_id:String(stop.client_id),appointment_at:stop.appointment_at?businessDateTimeInput(stop.appointment_at):'',objective:stop.objective??'',expected_duration_minutes:stop.expected_duration_minutes?String(stop.expected_duration_minutes):'',notes:stop.notes??''})));
 const [key]=useState(()=>crypto.randomUUID());const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>();
 const owner=plan?.salesperson_id??profile.id;
 const change=(name:string,value:string)=>set(previous=>({...previous,[name]:value}));
 const updateStop=(index:number,patch:Partial<StopDraft>)=>setStops(previous=>previous.map((stop,position)=>position===index?{...stop,...patch}:stop));
 const move=(index:number,direction:number)=>setStops(previous=>{const next=[...previous];const target=index+direction;if(target<0||target>=next.length)return previous;[next[index],next[target]]=[next[target],next[index]];return next;});
 function addStop(){setStops(previous=>[...previous,{client_id:'',appointment_at:v.date?`${v.date}T09:00`:'',objective:'',expected_duration_minutes:'',notes:''}]);}
 async function save(submit:boolean){setBusy(true);setError(undefined);try{
  if(submit&&!stops.length)throw new Error('destinationRequired');
  if(stops.some(stop=>!stop.client_id)&&(submit||stops.length))throw new Error('invalid');
  if(stops.some(stop=>stop.appointment_at&&businessDateInput(businessInputToInstant(stop.appointment_at))!==v.date))throw new Error('stopDateMismatch');
  const payload=stops.map((stop,index)=>({...(stop.id?{id:stop.id}:{}),client_id:stop.client_id,appointment_at:stop.appointment_at?businessInputToInstant(stop.appointment_at):null,objective:stop.objective,expected_duration_minutes:stop.expected_duration_minutes?Number(stop.expected_duration_minutes):null,notes:stop.notes,sequence:index+1}));
  await rpc('save_itinerary',{p_key:key,p_id:plan?.id??null,p_title:v.title,p_salesperson:Number(owner),p_date:v.date,p_start:v.start_location||null,p_transport:v.transport_mode||null,p_duration:v.expected_duration_minutes?Number(v.expected_duration_minutes):null,p_notes:v.notes||null,p_stops:payload,p_request:plan?.travel_request_id??null,p_submit:submit});
  onSaved(submit?'itinerarySubmitted':'itinerarySaved');
 }catch(next){setError(next);}finally{setBusy(false);}}
 return <Dialog title={plan?t('editItinerary'):t('newItinerary')} onClose={onClose}><form className="field-form" noValidate onSubmit={event=>{event.preventDefault();void save(false);}}>
  <p className="field-note">{t('fieldTravelSequenceHint')}</p><p className="field-note"><strong>{person?.name??profile.name}</strong> · {employeeLabel(person,language)}</p>
  <div className="field-form-grid"><Field label="itineraryTitle"><input required minLength={3} maxLength={200} value={v.title} onChange={event=>change('title',event.target.value)}/></Field><Field label="itineraryDate"><input required type="date" value={v.date} onChange={event=>change('date',event.target.value)}/></Field><Field label="startLocation"><input maxLength={200} value={v.start_location} onChange={event=>change('start_location',event.target.value)}/></Field><Field label="transportMode"><select value={v.transport_mode} onChange={event=>change('transport_mode',event.target.value)}><option value="">{t('choose')}</option>{TRANSPORT.map(value=><option key={value} value={value}>{t(value)}</option>)}</select></Field><Field label="expectedDuration"><input type="number" min="1" max="1440" value={v.expected_duration_minutes} onChange={event=>change('expected_duration_minutes',event.target.value)}/></Field></div>
  <Field label="itineraryNotes"><textarea maxLength={10000} value={v.notes} onChange={event=>change('notes',event.target.value)}/></Field>
  <section className="field-stops"><header><h3>{t('itineraryStops')}</h3><DynamicButton type="button" className="text-button" onClick={addStop}><Plus size={15}/>{t('addStop')}</DynamicButton></header>{stops.length===0?<p className="field-empty">{t('noStops')}</p>:stops.map((stop,index)=><article className="field-stop-edit" key={stop.id??`new-${index}`}>
   <div className="field-stop-head"><strong>{index+1}. {t('sequence')}</strong><div><DynamicButton type="button" disabled={index===0} aria-label={t('moveStopUp')} onClick={()=>move(index,-1)}><ChevronUp size={15}/></DynamicButton><DynamicButton type="button" disabled={index===stops.length-1} aria-label={t('moveStopDown')} onClick={()=>move(index,1)}><ChevronDown size={15}/></DynamicButton><DynamicButton type="button" aria-label={t('removeStop')} onClick={()=>setStops(previous=>previous.filter((_,position)=>position!==index))}><Trash2 size={15}/></DynamicButton></div></div>
   <div className="field-form-grid"><Field label="stopClient"><select required value={stop.client_id} aria-label={`${t('stopClient')} ${index+1}`} onChange={event=>updateStop(index,{client_id:event.target.value})}><option value="">{t('choose')}</option>{clients.map(client=><option key={client.id} value={client.id}>{client.name}</option>)}</select></Field><Field label="appointmentAt"><input type="datetime-local" value={stop.appointment_at} onChange={event=>updateStop(index,{appointment_at:event.target.value})}/></Field><Field label="stopDuration"><input type="number" min="1" max="1440" value={stop.expected_duration_minutes} onChange={event=>updateStop(index,{expected_duration_minutes:event.target.value})}/></Field></div>
   <Field label="objective"><input maxLength={1000} value={stop.objective} onChange={event=>updateStop(index,{objective:event.target.value})}/></Field>
   <Field label="stopNotes"><textarea maxLength={2000} value={stop.notes} onChange={event=>updateStop(index,{notes:event.target.value})}/></Field>
  </article>)}</section>
  {!!error&&<ErrorNotice error={error}/>}<div className="dialog-actions"><DynamicButton type="button" onClick={onClose}>{t('cancel')}</DynamicButton><DynamicButton type="button" disabled={busy} onClick={()=>void save(false)}>{t('saveDraft')}</DynamicButton>{(!plan||plan.status==='draft')&&<DynamicButton type="button" className="primary" disabled={busy} onClick={()=>void save(true)}>{t('submitItinerary')}</DynamicButton>}{plan&&plan.status!=='draft'&&<DynamicButton type="button" className="primary" disabled={busy} onClick={()=>void save(false)}>{t('saveChanges')}</DynamicButton>}</div>
 </form></Dialog>;
}

function ItineraryDetail({plan,person,stops,request,clientById,profile,admin,busy,onClose,onEdit,onOpenRequest,onRun}:{plan:Row;person?:Row;stops:Row[];request:Row|null;clientById:Map<string,Row>;profile:Profile;admin:boolean;busy:boolean;onClose:()=>void;onEdit:()=>void;onOpenRequest:(id:number)=>void;onRun:(action:()=>Promise<unknown>,message:string)=>Promise<void>}){
 const {t,language}=usePreferences();const [confirmCancel,setConfirmCancel]=useState(false);const active=stops.filter(stop=>stop.status!=='cancelled');const completed=active.filter(stop=>stop.visit_id!=null).length;
 const editable=OPEN_PLAN.includes(plan.status)&&(admin||plan.salesperson_id===profile.id);
 return <Dialog title={`${t('itineraryMeta')} · #${plan.id}`} onClose={onClose}>
  <dl className="field-meta-list"><div><dt>{t('salesperson')}</dt><dd>{person?.name??`#${plan.salesperson_id}`} · {employeeLabel(person,language)}</dd></div><div><dt>{t('itineraryTitle')}</dt><dd>{plan.title||'—'}</dd></div><div><dt>{t('itineraryDate')}</dt><dd>{dateOnly(plan.date,language)}</dd></div><div><dt>{t('status')}</dt><dd><Status value={plan.status}/></dd></div><div><dt>{t('startLocation')}</dt><dd>{plan.start_location||t('notSpecified')}</dd></div><div><dt>{t('transportMode')}</dt><dd>{TRANSPORT.includes(plan.transport_mode)?t(plan.transport_mode):t('notSpecified')}</dd></div><div><dt>{t('expectedDuration')}</dt><dd>{plan.expected_duration_minutes??'—'}</dd></div><div><dt>{t('plannedVisits')}</dt><dd>{active.length}</dd></div><div><dt>{t('completedVisits')}</dt><dd>{completed}</dd></div><div><dt>{t('submittedAt')}</dt><dd>{dateTime(plan.submitted_at,language)}</dd></div><div><dt>{t('linkedTravelRequest')}</dt><dd>{request?<DynamicButton type="button" className="text-button" onClick={()=>onOpenRequest(Number(request.id))}>#{request.id} · {t(request.status)}</DynamicButton>:'—'}</dd></div></dl>
  {plan.notes&&<p className="field-note">{plan.notes}</p>}
  <section className="field-stops"><header><h3>{t('itineraryStops')}</h3><span className="small-label">{t('plannedVisits')} ≠ {t('completedVisits').toLowerCase()}</span></header>{active.length===0?<p className="field-empty">{t('noStops')}</p>:<ol className="field-stop-list">{active.map(stop=><li key={stop.id}><div><strong>{stop.sequence}. {clientById.get(String(stop.client_id))?.name??`#${stop.client_id}`}</strong><span>{stop.appointment_at?dateTime(stop.appointment_at,language):t('notSpecified')}{stop.objective?` · ${stop.objective}`:''}</span>{stop.notes&&<small>{stop.notes}</small>}</div><div className="field-stop-state"><Status value={stop.status}/>{stop.visit_id?<span className="field-visit-link">{t('visitLinked')} #{stop.visit_id}</span>:<span className="field-visit-link muted">{t('visitNotLinked')}</span>}</div></li>)}</ol>}</section>
  {plan.status==='partially_completed'&&<p className="field-note">{t('visitNotLinked')}</p>}
  <div className="dialog-actions">{editable&&<DynamicButton type="button" disabled={busy} onClick={onEdit}>{t('editItinerary')}</DynamicButton>}{['planned','partially_completed'].includes(plan.status)&&(admin||plan.salesperson_id===profile.id)&&<DynamicButton type="button" disabled={busy} onClick={()=>void onRun(()=>rpc('start_itinerary',{p_id:plan.id}),'itineraryStarted')}>{t('startItinerary')}</DynamicButton>}{['planned','in_progress','partially_completed'].includes(plan.status)&&(admin||plan.salesperson_id===profile.id)&&<DynamicButton type="button" className="primary" disabled={busy} onClick={()=>void onRun(()=>rpc('finish_itinerary',{p_id:plan.id,p_cancel:false}),'itineraryFinished')}>{t('finishItinerary')}</DynamicButton>}{!CLOSED_PLAN.includes(plan.status)&&(admin||plan.salesperson_id===profile.id)&&<DynamicButton type="button" disabled={busy} onClick={()=>{if(!confirmCancel){setConfirmCancel(true);return;}void onRun(()=>rpc('finish_itinerary',{p_id:plan.id,p_cancel:true}),'itineraryCancelled');}}>{confirmCancel?t('confirmCancel'):t('cancelItinerary')}</DynamicButton>}<DynamicButton type="button" onClick={onClose}>{t('close')}</DynamicButton></div>
 </Dialog>;
}

type ItemDraft={kind:string;label:string;amount:string};

function RequestEditor({scope,profile,person,request,items,plans,clients,onClose,onSaved}:{scope:string;profile:Profile;person?:Row;request:Row|null;items:Row[];plans:Row[];clients:Row[];onClose:()=>void;onSaved:(message:string)=>void}){
 const {t,language}=usePreferences();const start=businessDateTimeInput();const [v,set]=useState({purpose:request?.purpose??'',origin:request?.origin??'',destination:request?.destination??'',depart_at:request?.depart_at?businessDateTimeInput(request.depart_at):start,return_at:request?.return_at?businessDateTimeInput(request.return_at):businessDateTimeInput(new Date(Date.now()+86400000)),client_id:request?.client_id?String(request.client_id):'',advance_required:!!request?.advance_required,notes:request?.notes??''});
 const [lines,setLines]=useState<ItemDraft[]>(()=>items.length?items.map(item=>({kind:item.kind,label:item.label,amount:String(item.amount)})):[{kind:'transport',label:'',amount:''}]);
 const [links,setLinks]=useState<string[]>(()=>plans.filter(plan=>plan.travel_request_id===request?.id).map(plan=>String(plan.id)));
 const [key]=useState(()=>crypto.randomUUID());const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>();
 const owner=request?.salesperson_id??profile.id;const departDate=v.depart_at.slice(0,10);const returnDate=v.return_at.slice(0,10);const eligible=plans.filter(plan=>plan.salesperson_id===owner&&(!plan.travel_request_id||plan.travel_request_id===request?.id)&&(['planned','in_progress','partially_completed'].includes(plan.status)||plan.travel_request_id===request?.id)&&(plan.date>=departDate&&plan.date<=returnDate||plan.travel_request_id===request?.id));
 const change=(name:string,value:string|boolean)=>set(previous=>({...previous,[name]:value}));
 const total=lines.reduce((sum,line)=>sum+(Number(line.amount)||0),0);
 async function save(submit:boolean){setBusy(true);setError(undefined);try{
  const depart=businessInputToInstant(v.depart_at);const back=businessInputToInstant(v.return_at);if(new Date(back)<=new Date(depart))throw new Error('endBeforeStart');if(links.length===0)throw new Error('travelItineraryRequired');
  if(lines.some(line=>!line.label.trim()||line.amount===''))throw new Error('invalid');
  await rpc('save_travel_request',{p_key:key,p_id:request?.id??null,p_purpose:v.purpose,p_origin:v.origin,p_destination:v.destination,p_depart:depart,p_return:back,p_client:v.client_id?Number(v.client_id):null,p_advance:v.advance_required,p_notes:v.notes||null,p_items:lines.map(line=>({kind:line.kind,label:line.label.trim(),amount:line.amount})),p_itineraries:links.map(Number),p_submit:submit});
  onSaved(submit?'requestSubmitted':'requestSaved');
 }catch(next){setError(next);}finally{setBusy(false);}}
 return <Dialog title={request?t('editTravelRequest'):t('newTravelRequest')} onClose={onClose}><form className="field-form" noValidate onSubmit={event=>{event.preventDefault();void save(false);}}>
  <p className="field-note">{t('fieldTravelSequenceHint')}</p><p className="field-note"><strong>{person?.name??profile.name}</strong> · {employeeLabel(person,language)}</p>
  <Field label="requestPurpose"><textarea required minLength={3} maxLength={10000} value={v.purpose} onChange={event=>change('purpose',event.target.value)}/></Field>
  <div className="field-form-grid"><Field label="origin"><input required minLength={2} maxLength={200} value={v.origin} onChange={event=>change('origin',event.target.value)}/></Field><Field label="destination"><input required minLength={2} maxLength={200} value={v.destination} onChange={event=>change('destination',event.target.value)}/></Field><Field label="departAt"><input required type="datetime-local" value={v.depart_at} onChange={event=>change('depart_at',event.target.value)}/><small>{t('businessTimeZone')}</small></Field><Field label="returnAt"><input required type="datetime-local" value={v.return_at} onChange={event=>change('return_at',event.target.value)}/><small>{t('businessTimeZone')}</small></Field><Field label="requestClient"><select value={v.client_id} onChange={event=>change('client_id',event.target.value)}><option value="">{t('choose')}</option>{clients.map(client=><option key={client.id} value={client.id}>{client.name}</option>)}</select></Field></div>
  <label className="check-line"><input type="checkbox" checked={v.advance_required} onChange={event=>change('advance_required',event.target.checked)}/>{t('advanceRequired')}</label>
  <section className="field-stops"><header><h3>{t('requestItems')}</h3><DynamicButton type="button" className="text-button" onClick={()=>setLines(previous=>[...previous,{kind:'transport',label:'',amount:''}])}><Plus size={15}/>{t('addItem')}</DynamicButton></header>{lines.map((line,index)=><div className="field-item-edit" key={index}><Field label="itemKind"><select value={line.kind} aria-label={`${t('itemKind')} ${index+1}`} onChange={event=>setLines(previous=>previous.map((item,position)=>position===index?{...item,kind:event.target.value}:item))}>{ITEM_KINDS.map(kind=><option key={kind} value={kind}>{t(kind)}</option>)}</select></Field><Field label="itemLabel"><input required maxLength={200} value={line.label} aria-label={`${t('itemLabel')} ${index+1}`} onChange={event=>setLines(previous=>previous.map((item,position)=>position===index?{...item,label:event.target.value}:item))}/></Field><Field label="itemAmount"><input required type="number" min="0" step="0.01" value={line.amount} aria-label={`${t('itemAmount')} ${index+1}`} onChange={event=>setLines(previous=>previous.map((item,position)=>position===index?{...item,amount:event.target.value}:item))}/></Field>{lines.length>1&&<DynamicButton type="button" aria-label={t('removeItem')} onClick={()=>setLines(previous=>previous.filter((_,position)=>position!==index))}><X size={16}/></DynamicButton>}</div>)}<p className="field-total">{t('totalEstimated')}: <strong>{formatMoney(total,'en')}</strong></p></section>
  <section className="field-stops"><header><h3>{t('selectItineraries')} · {t('required')}</h3><span>{links.length} selected</span></header>{eligible.length===0?<p className="field-empty">{t('noEligibleItinerariesHint')}</p>:<div className="field-links">{eligible.map(plan=><label key={plan.id}><input type="checkbox" checked={links.includes(String(plan.id))} onChange={event=>setLinks(previous=>event.target.checked?[...previous,String(plan.id)]:previous.filter(id=>id!==String(plan.id)))}/><span><strong>{plan.title||`#${plan.id}`}</strong> · #{plan.id} · {dateOnly(plan.date,language)} · {t(plan.status)}</span></label>)}</div>}</section>
  <Field label="notes"><textarea maxLength={10000} value={v.notes} onChange={event=>change('notes',event.target.value)}/></Field>
  {!!error&&<ErrorNotice error={error}/>}<div className="dialog-actions"><DynamicButton type="button" onClick={onClose}>{t('cancel')}</DynamicButton><DynamicButton type="button" disabled={busy||links.length===0} onClick={()=>void save(false)}>{t('saveDraft')}</DynamicButton><DynamicButton type="button" className="primary" disabled={busy||links.length===0} onClick={()=>void save(true)}>{t('submitRequest')}</DynamicButton></div>
 </form></Dialog>;
}

function RequestDetail({scope,request,person,items,plans,client,profile,admin,busy,onClose,onEdit,onDecide,onRun}:{scope:string;request:Row;person?:Row;items:Row[];plans:Row[];client?:Row;profile:Profile;admin:boolean;busy:boolean;onClose:()=>void;onEdit:()=>void;onDecide:(action:string)=>void;onRun:(action:()=>Promise<unknown>,message:string)=>Promise<void>}){
 const {t,language}=usePreferences();const [confirmCancel,setConfirmCancel]=useState(false);
 const owner=request.salesperson_id===profile.id;const editable=['draft','returned','pending'].includes(request.status)&&owner;const docsOpen=['draft','returned'].includes(request.status)&&owner;
 const total=items.reduce((sum,item)=>sum+amount(item.amount),0);
 return <Dialog title={`${t('requestMeta')} · #${request.id}`} onClose={onClose}>
  <dl className="field-meta-list"><div><dt>{t('salesperson')}</dt><dd>{person?.name??`#${request.salesperson_id}`} · {employeeLabel(person,language)}</dd></div><div><dt>{t('requestPurpose')}</dt><dd>{request.purpose||'—'}</dd></div><div><dt>{t('status')}</dt><dd><Status value={request.status}/></dd></div><div><dt>{t('origin')}</dt><dd>{request.origin||'—'}</dd></div><div><dt>{t('destination')}</dt><dd>{request.destination||'—'}</dd></div><div><dt>{t('departAt')}</dt><dd>{dateTime(request.depart_at,language)}</dd></div><div><dt>{t('returnAt')}</dt><dd>{dateTime(request.return_at,language)}</dd></div><div><dt>{t('requestClient')}</dt><dd>{client?.name??'—'}</dd></div><div><dt>{t('advanceRequired')}</dt><dd>{request.advance_required?t('yes'):t('no')}</dd></div><div><dt>{t('submittedAt')}</dt><dd>{dateTime(request.submitted_at,language)}</dd></div><div><dt>{t('decidedAt')}</dt><dd>{dateTime(request.decided_at,language)}</dd></div>{request.decision_reason&&<div><dt>{t('decisionReason')}</dt><dd>{request.decision_reason}</dd></div>}</dl>
  <section className="field-stops"><header><h3>{t('requestItems')}</h3><strong>{formatMoney(total,language)}</strong></header>{items.length===0?<p className="field-empty">{t('noRequests')}</p>:<div className="table-wrap"><table><thead><tr><th>{t('itemKind')}</th><th>{t('itemLabel')}</th><th>{t('itemAmount')}</th></tr></thead><tbody>{items.map(item=><tr key={item.id}><td>{t(item.kind)}</td><td>{item.label}</td><td>{formatMoney(item.amount,language)}</td></tr>)}</tbody></table></div>}</section>
  <section className="field-stops"><header><h3>{t('linkedItineraries')}</h3></header>{plans.length===0?<p className="field-empty">{t('noItineraries')}</p>:<div className="field-links read">{plans.map(plan=><span key={plan.id}>{plan.title||`#${plan.id}`} · {dateOnly(plan.date,language)} · {t(plan.status)}</span>)}</div>}</section>

  {request.notes&&<p className="field-note">{request.notes}</p>}
  <div className="dialog-actions">
   {editable&&<DynamicButton type="button" disabled={busy} onClick={onEdit}>{t('editTravelRequest')}</DynamicButton>}
   {editable&&request.status!=='pending'&&<DynamicButton type="button" disabled={busy} onClick={()=>void onRun(()=>rpc('submit_travel_request',{p_id:request.id}),'requestSubmitted')}>{t('submitRequest')}</DynamicButton>}
   {['admin','finance_officer'].includes(profile.role)&&(PENDING_REQUEST.includes(request.status)||request.status==='finance_review')&&<><DynamicButton type="button" className="primary" onClick={()=>onDecide(profile.role==='finance_officer'||request.status==='finance_review'?'finance-approve':'approve')}>{request.status==='finance_review'?t('financeApprove'):t('approveRequest')}</DynamicButton><DynamicButton type="button" onClick={()=>onDecide(profile.role==='finance_officer'||request.status==='finance_review'?'finance-reject':'return')}>{request.status==='finance_review'?t('financeReject'):t('returnRequest')}</DynamicButton>{request.status!=='finance_review'&&<DynamicButton type="button" onClick={()=>onDecide(profile.role==='finance_officer'?'finance-reject':'reject')}>{t('rejectRequest')}</DynamicButton>}</>}
   {profile.role==='admin'&&request.status==='approved'&&<DynamicButton type="button" disabled={busy} onClick={()=>void onRun(()=>rpc('advance_travel_request',{p_id:request.id,p_status:'in_progress'}),'requestAdvanced')}>{t('markInProgress')}</DynamicButton>}
   {request.status==='in_progress'&&(owner||profile.role==='admin')&&<DynamicButton type="button" className="primary" disabled={busy} onClick={()=>void onRun(()=>rpc('advance_travel_request',{p_id:request.id,p_status:'completed'}),'requestAdvanced')}>{t('markCompleted')}</DynamicButton>}
   {!['completed','cancelled'].includes(request.status)&&(owner||profile.role==='admin')&&<DynamicButton type="button" disabled={busy} onClick={()=>{if(!confirmCancel){setConfirmCancel(true);return;}void onRun(()=>rpc('advance_travel_request',{p_id:request.id,p_status:'cancelled'}),'requestAdvanced');}}>{confirmCancel?t('confirmCancel'):t('cancelRequest')}</DynamicButton>}
   <DynamicButton type="button" onClick={onClose}>{t('close')}</DynamicButton>
  </div>
  <p className="field-note">{t('roleApprovalNote')} {t('estimatedVsActual')}</p>
 </Dialog>;
}

function DecisionDialog({request,action,onClose,onSaved}:{request:Row;action:string;onClose:()=>void;onSaved:(message:string)=>void}){
 const {t}=usePreferences();const finance=action.startsWith('finance-');const decision=action==='approve'||action==='finance-approve'?'approve':action==='return'?'return':'reject';
 const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>();
 async function submit(){setBusy(true);setError(undefined);try{
  if(decision==='reject'&&reason.trim().length<1)throw new Error('reasonRequired');
  if(decision==='return'&&reason.trim().length<3)throw new Error('reasonRequired');
  await rpc(finance?'finance_decide_travel_request':'decide_travel_request',{p_id:request.id,p_decision:decision,p_reason:reason.trim()||null});
  onSaved('requestDecision');
 }catch(next){setError(next);}finally{setBusy(false);}}
 return <Dialog title={`${t('decision')} · #${request.id}`} onClose={onClose}><p>{request.purpose||request.destination}</p><p className="field-note">{t('roleApprovalNote')} {t('notificationScope')}</p><form className="field-form" noValidate onSubmit={event=>{event.preventDefault();void submit();}}>{decision!=='approve'&&<Field label="decisionReason"><textarea required minLength={decision==='return'?3:1} maxLength={2000} value={reason} onChange={event=>setReason(event.target.value)}/></Field>}{!!error&&<ErrorNotice error={error}/>}<div className="dialog-actions"><DynamicButton type="button" onClick={onClose}>{t('cancel')}</DynamicButton><DynamicButton className="primary" disabled={busy}>{t(decision==='approve'?(finance?'financeApprove':'approveRequest'):decision==='return'?'returnRequest':'rejectRequest')}</DynamicButton></div></form></Dialog>;
}
