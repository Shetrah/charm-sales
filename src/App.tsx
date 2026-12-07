import { useEffect, useState, useRef, lazy, Suspense } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Navigate, NavLink, Route, Routes, useNavigate, useSearchParams, useLocation, Link } from 'react-router-dom';

import type { Session } from '@supabase/supabase-js';

import { LayoutDashboard, Users, Package, ShoppingBag, CreditCard, Wallet, MapPin, CalendarDays, Receipt, ClipboardList, Route as RouteIcon, ShieldCheck, LogOut, ArrowUpRight, Plus, Search, Menu, Factory, BriefcaseBusiness, X, Languages, Sun, Moon, CircleHelp, BarChart3, Plane, UserRound, Truck, Boxes, Banknote, RotateCcw, Play } from 'lucide-react';

import { configured, rpc, supabase } from './lib/supabase';

import { authenticationError, databaseError } from './lib/errors';

import { columns, list, listRecord, nairobiDate, type Profile, type Row } from './lib/data';

import { formatBusinessDateTime } from './lib/dates';

import { usePreferences } from './i18n';

import { Preferences, Loading, ErrorNotice, Field, PasswordField, Status, useDebounce } from './components';

import { useLiveUpdates } from './live';

import { TeamCards, StaffDetail, StaffAvatar } from './Team';

import { RecordCards } from './RecordCards';

const Dashboard=lazy(()=>import('./Dashboard'));

const AdminDashboard=lazy(()=>import('./AdminDashboard'));

const AdminNavigation=lazy(()=>import('./AdminNavigation'));

const AdminFrameworkModule=lazy(()=>import('./AdminFrameworkModule'));

const ChatWidget=lazy(()=>import('./ChatWidget'));

const Notifications=lazy(()=>import('./Notifications'));

const SalesOperations=lazy(()=>import('./SalesOperations'));

import { financePages, financePath } from './finance/lib/financeNavigation';

const DailyRoutes=lazy(()=>import('./DailyRoutes'));

const FinanceRouter=lazy(()=>import('./finance/FinanceRouter'));

const Reports=lazy(()=>import('./Reports'));
const AllSalesWorkReports=lazy(()=>import('./AllSalesWorkReports'));

const AdminProductionOverview=lazy(()=>import('./AdminProductionOverview'));

const AdminFinanceOverview=lazy(()=>import('./AdminFinanceOverview'));

const AdminSalesOverview=lazy(()=>import('./AdminSalesOverview'));

const AdminHROverview=lazy(()=>import('./AdminHROverview'));

const HRPortal=lazy(()=>import('./HRPortal'));

const AdminApprovalCentre=lazy(()=>import('./AdminApprovalCentre'));

const AdminExecutiveReports=lazy(()=>import('./AdminExecutiveReports'));

const AdminAuditActivity=lazy(()=>import('./AdminAuditActivity'));

const AdminUserManagement=lazy(()=>import('./AdminUserManagement'));

const AdminRoleManagement=lazy(()=>import('./AdminRoleManagement'));

const FullTimeWorkReport=lazy(()=>import('./FullTimeWorkReport'));

const PartTimeWorkReport=lazy(()=>import('./PartTimeWorkReport'));

const FullTimeApplicationApproval=lazy(()=>import('./FullTimeApplicationApproval'));

const PartTimeApplicationApproval=lazy(()=>import('./PartTimeApplicationApproval'));

import { enrich } from './lib/insights';

import { formatMoney, settlement } from './finance';

import { cents, decimal } from './lib/money';

import { captureLocation } from './lib/location';

import EmployeeLocationTracker from './EmployeeLocationTracker';

import { RecordForm, ReviewDialog, DetailDialog } from './workflows';

import { ContractPreview, OrderEditor, contractStatusKey } from './OrderWorkflow';

const HR_NAV=[['dashboard','/hr',LayoutDashboard],['employeeDirectory','/hr/employees',Users],['attendance','/hr/attendance',CalendarDays],['monthlyPerformanceEvaluation','/hr/performance',BarChart3],['rewardsPunishmentsRetention','/hr/records',ShieldCheck],['employmentContract','/hr/contracts',BriefcaseBusiness],['payroll','/hr/payroll',Banknote]] as const;

const Production=lazy(()=>import('./Production'));

const Visits=lazy(()=>import('./Visits'));

const FieldTravel=lazy(()=>import('./FieldTravel'));

const PeoplePerformance=lazy(()=>import('./PeoplePerformance'));

const Logistics=lazy(()=>import('./Logistics'));

const SearchCentre=lazy(()=>import('./SearchCentre'));

const SystemGuide=lazy(()=>import('./SystemGuide'));

import { MyProfile } from './MyProfile';

import { DynamicButton } from './DynamicButton';

const sections=[['dashboard',LayoutDashboard],['logisticsDashboard',LayoutDashboard],['visits',MapPin],['field',Plane],['orders',ShoppingBag],['clients',Users],['people',UserRound],['reporting',BarChart3],['reports',ClipboardList],['salesOpsTitle',BriefcaseBusiness],['finance',Wallet],['payments',CreditCard],['balances',Wallet],['products',Package],['inventory',Boxes],['production',Factory],['logistics',Truck],['plans',CalendarDays],['expenses',Receipt],['routes',RouteIcon],['staff',Users],['audit',ShieldCheck]] as const;



const LazyAdminNavigation=()=> <Suspense fallback={null}><AdminNavigation/></Suspense>;



export default function App(){

 const [session,setSession]=useState<Session|null>(null);const [ready,setReady]=useState(!configured);const qc=useQueryClient();const identity=useRef<string|undefined>(undefined);const roleIdentity=useRef<string|undefined>(undefined);

 useEffect(()=>{if(!supabase)return;let alive=true;const {data}=supabase.auth.onAuthStateChange((_event,next)=>{if(alive){if(next?.user.id!==identity.current){qc.clear();identity.current=next?.user.id;}setSession(next);setReady(true);}});return()=>{alive=false;data.subscription.unsubscribe();};},[qc]);

 const profile=useQuery({queryKey:[session?.user.id,'profile'],enabled:!!session,retry:false,refetchOnWindowFocus:false,queryFn:async()=>{const id=await rpc<number|null>('actor');if(!id)throw new Error('unmapped');// Try full select including must_change_password; fall back if the column doesn't exist yet.

 const {data,error}=await supabase!.from('users').select('id,name,email,role,active,staff_code,photo_path,phone,territory,must_change_password').eq('id',id).single();if(!error)return {...data,must_change_password:data.must_change_password??false} as Profile;

 // Column not found (migration not yet applied) — retry without it.

 if(error.code==='PGRST204'||error.code==='PGRST116'||error.message?.includes('must_change_password')||error.message?.includes('column')){const {data:d2,error:e2}=await supabase!.from('users').select('id,name,email,role,active,staff_code,photo_path,phone,territory').eq('id',id).single();if(e2)throw new Error('unmapped');return {...d2,must_change_password:false} as Profile;}

 throw databaseError(error);}});

 useEffect(()=>{if(!profile.data)return;const next=`${session?.user.id}:${profile.data.role}`;if(roleIdentity.current&&roleIdentity.current!==next)void qc.resetQueries({predicate:q=>q.queryKey[0]===session?.user.id&&q.queryKey[1]!=='profile'});roleIdentity.current=next;},[profile.data?.role,session?.user.id,qc]);

 if(!ready)return <Loading/>;

 if(!session)return <Login/>;

 if(['/auth/callback','/account/password'].includes(location.pathname))return <PasswordSetup/>;

 if(profile.isPending)return <Loading/>;

 if(profile.isError)return <div className="login-panel"><Preferences/><ErrorNotice error={profile.error} retry={()=>profile.refetch()}/><DynamicButton onClick={()=>supabase?.auth.signOut()}>Sign out / 退出登录</DynamicButton></div>;

 return <Workspace profile={profile.data} scope={session.user.id}/>;

}

function Login(){

 const {t}=usePreferences();const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>(null);const [sent,setSent]=useState(false);

 async function submit(reset=false){setBusy(true);setError(null);try{if(!supabase)throw new Error('configuration');const {error}=reset?await supabase.auth.resetPasswordForEmail(email,{redirectTo:`${location.origin}/auth/callback`}):await supabase.auth.signInWithPassword({email,password});if(error)throw authenticationError(error);if(reset)setSent(true);}catch(e){setError(e);}finally{setBusy(false);}}

 return <main className="login"><section className="login-story"><img src="/assets/charm-logo.png" alt="Charm Kenya"/><span className="eyebrow">CHARM KENYA</span><h1>{t('welcome')}</h1><p>{t('intro')}</p><div className="story-orbits"><div/><div/><div/></div></section><section className="login-form"><Preferences/><div className="login-panel"><span className="eyebrow">CHARM KENYA</span><h2>{t('portal')}</h2><p>{t('intro')}</p>{!configured&&<ErrorNotice error={new Error('configuration')}/>}{!!error&&<ErrorNotice error={error}/ >}{sent&&<div className="notice" role="status">{t('resetSent')}</div>}<form noValidate onSubmit={e=>{e.preventDefault();if(!e.currentTarget.checkValidity()){setError(new Error('invalid'));return;}submit();}}><Field label="email"><input required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></Field><PasswordField label="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/><DynamicButton className="primary" disabled={busy||!configured}>{t(busy?'loading':'login')}<ArrowUpRight size={18}/></DynamicButton><DynamicButton type="button" className="text-button" disabled={busy||!email||!configured} onClick={()=>submit(true)}>{t('reset')}</DynamicButton></form></div></section></main>;

}

function PasswordSetup(){const {t}=usePreferences();const navigate=useNavigate();const [password,set]=useState('');const [error,setError]=useState<unknown>();const [busy,setBusy]=useState(false);return <main className="login-panel"><Preferences/><h1>{t('updatePassword')}</h1><form noValidate onSubmit={async e=>{e.preventDefault();if(!e.currentTarget.checkValidity()){setError(new Error('invalid'));return;}setBusy(true);const {error}=await supabase!.auth.updateUser({password});setBusy(false);if(error)setError(new Error('invalid'));else{navigate('/');location.reload();}}}><PasswordField label="passwordNew" required minLength={6} autoComplete="new-password" value={password} onChange={e=>set(e.target.value)}/>{!!error&&<ErrorNotice error={error}/>}<DynamicButton disabled={busy} className="primary">{t(busy?'saving':'updatePassword')}</DynamicButton></form></main>;}

function MandatoryPasswordChange({ profile }: { profile: Profile }) {

  const { t } = usePreferences();

  const [password, set] = useState('');

  const [confirm, setConfirm] = useState('');

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState<unknown>();

  return (

    <main className="login-panel">

      <Preferences />

      <span className="eyebrow">CHARM COMPANY HUB</span>

      <h1>{t('mandatoryPasswordChangeTitle')}</h1>

      <p>{t('mandatoryPasswordChangeHint')}</p>

      <form noValidate onSubmit={async e => {

        e.preventDefault();

        if (password !== confirm) { setError(new Error('passwordMismatch')); return; }

        if (password.length < 8) { setError(new Error('passwordTooShort')); return; }

        setBusy(true); setError(undefined);

        try {

          const { error: authError } = await supabase!.auth.updateUser({ password });

          if (authError) throw authError;

          await rpc('clear_password_change_flag');

          location.reload();

        } catch (e) { setError(e); } finally { setBusy(false); }

      }}>

        <PasswordField label="passwordNew" required minLength={8} autoComplete="new-password" value={password} onChange={e => set(e.target.value)} />

        <PasswordField label="passwordConfirm" required minLength={8} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />

        {!!error && <ErrorNotice error={error} />}

        <DynamicButton className="primary" disabled={busy}>{t(busy ? 'saving' : 'updatePassword')}</DynamicButton>

        <DynamicButton type="button" className="text-button" onClick={() => supabase?.auth.signOut()}>{t('logout')}</DynamicButton>

      </form>

    </main>

  );

}

function Workspace({profile,scope}:{profile:Profile;scope:string}){

 const {t,theme,toggleLanguage,toggleTheme}=usePreferences();const currentLocation=useLocation();const financialWorkspace=['finance_officer','cashier'].includes(profile.role)||(profile.role==='admin'&&currentLocation.pathname.startsWith('/finance'));const hrWorkspace=profile.role==='hr';const [open,setOpen]=useState(false);const menuRef=useRef<HTMLButtonElement>(null);const drawerRef=useRef<HTMLElement>(null);const connected=useLiveUpdates(scope);const fulfilmentWorkspace=profile.role==='logistics_manager';const deskSections=['orders','clients','products'];const salesWorkspace=['admin','salesperson'].includes(profile.role);const home=profile.role==='admin'?'/admin':profile.role==='salesperson'?'/sales':fulfilmentWorkspace?'/logistics-dashboard':profile.role==='cashier'?'/finance/cashier':profile.role==='hr'?'/hr':'/finance';

 const salesDay=useQuery<Row>({queryKey:[scope,'sales-workday-gate'],enabled:profile.role!=='admin',refetchInterval:15000,retry:false,queryFn:()=>rpc<Row>('employee_workday_status')});

 const primary=profile.role==='admin'?['dashboard','visits','field','orders','clients','reporting']:fulfilmentWorkspace?['logisticsDashboard','orders','logistics','inventory','production','clients','products']:['dashboard','visits','field','orders','clients','reports'];

 const sidebarFinancePages=profile.role==='cashier'?[['cashierDesk','cashierDesk',Banknote] as const]:financePages;const groups=financialWorkspace||hrWorkspace?[]:profile.role==='admin'?[{label:'workspaceNav',keys:primary},{label:'businessNav',keys:['salesOpsTitle','finance','payments','balances','products','production','logisticsDashboard','logistics','inventory']},{label:'monitoringNav',keys:['people','reports','routes','audit']}]:fulfilmentWorkspace?[{label:'fulfilmentNav',keys:primary}]:[{label:'workspaceNav',keys:primary},{label:'mySalesNav',keys:['salesOpsTitle','finance','balances','products']},{label:'fieldNav',keys:['routes']}];

 const label=(key:string)=>t(key==='reporting'?'reportsNav':key==='production'?'productionTitle':key==='logisticsDashboard'?'logisticsDashboard':key==='inventory'?'inventoryWorkspace':key==='logistics'?'logisticsNav':key==='people'?(profile.role==='admin'?'staffsNav':'peopleNav'):key==='plans'?'plans':key==='expenses'?'fieldRequests':key==='tripTracking'?'tripTracking':profile.role==='admin'&&['reports','routes'].includes(key)?`${key}AdminNav`:key);

 useEffect(()=>{if(!open)return;const previous=document.activeElement as HTMLElement|null;const overflow=document.body.style.overflow;document.body.style.overflow='hidden';const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false);};const outside=(event:PointerEvent)=>{const target=event.target as Node;if(!drawerRef.current?.contains(target)&&!menuRef.current?.contains(target))setOpen(false);};document.addEventListener('keydown',close);document.addEventListener('pointerdown',outside);return()=>{document.removeEventListener('keydown',close);document.removeEventListener('pointerdown',outside);document.body.style.overflow=overflow;previous?.focus?.();};},[open]);

 useEffect(()=>{setOpen(false);},[currentLocation.pathname]);

 if (profile.must_change_password && !currentLocation.pathname.includes('/account/password')) {

   return <MandatoryPasswordChange profile={profile} />;

 }

 return <div className="workspace">{profile.role==='salesperson'&&<EmployeeLocationTracker scope={scope} profile={profile}/> }<aside id="app-sidebar" ref={drawerRef} className={open?'sidebar open':'sidebar'} aria-label={t('navigation')}><DynamicButton type="button" className="sidebar-close icon-button" aria-label={t('closeMenu')} onClick={()=>setOpen(false)}><X size={20}/></DynamicButton><a className="brand" href={home}><img src="/assets/charm-logo.png" alt="Charm Kenya"/><span>CHARM <small>{t('portal')}</small></span></a>{profile.role==='admin'?<div className="sidebar-layout-admin"><div className="sidebar-profile-row"><Link to="/account/profile" onClick={()=>setOpen(false)} className="sidebar-profile-link"><StaffAvatar name={profile.name} path={profile.photo_path} className="avatar" label={profile.name}/><div className="sidebar-profile-text"><strong>{profile.name}</strong><small>{t(profile.role)}{profile.staff_code?` · ${profile.staff_code}`:''}</small></div></Link></div><nav className="sidebar-nav-scroll"><LazyAdminNavigation/></nav><div className="sidebar-bottom-bar"><div className="sidebar-utility-row"><Link to="/system-guide" onClick={()=>setOpen(false)} className="sidebar-bottom-icon" aria-label={t('systemUserGuide')}><CircleHelp size={16}/></Link><DynamicButton type="button" className="sidebar-bottom-icon" aria-label={t('languageLabel')} onClick={toggleLanguage}><Languages size={16}/></DynamicButton><DynamicButton type="button" className="sidebar-bottom-icon" aria-label={t(theme==='dark'?'lightMode':'darkMode')} onClick={toggleTheme}>{theme==='dark'?<Sun size={16}/>:<Moon size={16}/>}</DynamicButton></div><DynamicButton type="button" className="sidebar-bottom-signout" onClick={()=>supabase?.auth.signOut()}><LogOut size={15}/><span>{t('logout')}</span></DynamicButton></div></div>:<div className="sidebar-layout-admin sidebar-layout-user"><div className="sidebar-profile-row"><Link to="/account/profile" onClick={()=>setOpen(false)} className="sidebar-profile-link"><StaffAvatar name={profile.name} path={profile.photo_path} className="avatar" label={profile.name}/><div className="sidebar-profile-text"><strong>{profile.name}</strong><small>{t(profile.role)}{profile.staff_code?` · ${profile.staff_code}`:''}</small></div></Link></div><nav className="sidebar-nav-scroll">{groups.map(group=><div className="nav-group" key={group.label}><span>{t(group.label)}</span>{sections.filter(([key])=>group.keys.includes(key)).map(([key,Icon])=><NavLink onClick={()=>setOpen(false)} key={key} to={key==='payments'?financePath('payments'):profile.role==='salesperson'&&key==='finance'?'/my-requests':key==='salesOpsTitle'?'/sales-ops':key==='field'?'/field':key==='logisticsDashboard'?'/logistics-dashboard':key==='orders'&&fulfilmentWorkspace?'/orders':key==='logistics'&&fulfilmentWorkspace?'/logistics':key==='inventory'?'/inventory':`/${key}`}><Icon size={19}/>{label(key)}</NavLink>)}</div>)}{hrWorkspace&&<div className="nav-group"><span>{t('hrPortal')}</span>{HR_NAV.map(([key,to,Icon])=><NavLink key={key} end={to==='/hr'} to={to} onClick={()=>setOpen(false)}><Icon size={19}/>{t(key)}</NavLink>)}</div>}{salesWorkspace&&<SidebarItineraryNavigation onNavigate={()=>setOpen(false)}/>} {fulfilmentWorkspace&&<div className="nav-group"><span>{t('salesOpsTitle')}</span><NavLink to="/sales-ops?tab=availability" onClick={()=>setOpen(false)}><Boxes size={19}/>{t('availableToPromise')}</NavLink><NavLink to="/sales-ops?tab=samples" onClick={()=>setOpen(false)}><Package size={19}/>{t('sampleRequests')}</NavLink><NavLink to="/sales-ops?tab=returns" onClick={()=>setOpen(false)}><RotateCcw size={19}/>{t('returnsCredits')}</NavLink></div>}{financialWorkspace&&<div className="nav-group"><span>{t('financeNav')}</span>{sidebarFinancePages.map(([page,label,Icon])=><NavLink end key={page} to={profile.role==='cashier'?'/finance/cashier':financePath(page)} onClick={()=>setOpen(false)}><Icon size={19}/>{t(label)}</NavLink>)}{profile.role!=='cashier'&&<NavLink to="/production" onClick={()=>setOpen(false)}><Factory size={19}/>{t('productionTitle')}</NavLink>}</div>}</nav><div className="sidebar-bottom-bar sidebar-bottom-bar-user"><div className="sidebar-utility-row"><Link to="/system-guide" onClick={()=>setOpen(false)} className="sidebar-bottom-icon" aria-label={t('systemUserGuide')} title={t('systemUserGuide')}><CircleHelp size={16}/></Link><DynamicButton type="button" className="sidebar-bottom-icon" aria-label={t('languageLabel')} title={t('languageLabel')} onClick={toggleLanguage}><Languages size={16}/></DynamicButton><DynamicButton type="button" className="sidebar-bottom-icon" aria-label={t(theme==='dark'?'lightMode':'darkMode')} title={t(theme==='dark'?'lightMode':'darkMode')} onClick={toggleTheme}>{theme==='dark'?<Sun size={16}/>:<Moon size={16}/>}</DynamicButton></div><DynamicButton type="button" className="sidebar-bottom-signout" onClick={()=>supabase?.auth.signOut()}><LogOut size={15}/><span>{t('logout')}</span></DynamicButton></div></div>}</aside>{open&&<DynamicButton type="button" className="sidebar-scrim" aria-label={t('closeMenu')} onClick={()=>setOpen(false)}/>}<div className="main"><header><DynamicButton ref={menuRef} className="icon-button mobile-menu" aria-label={t(open?'closeMenu':'openMenu')} aria-expanded={open} aria-controls="app-sidebar" onClick={()=>setOpen(!open)}><Menu/></DynamicButton><a className="header-brand" href={home}><img src="/assets/charm-logo.png" alt="Charm"/><span>COMPANY HUB</span></a><span className="header-caption">CHARM KENYA <span>/</span> {profile.role==='admin'?'CENTRAL ADMINISTRATION':t(hrWorkspace?'hrPortal':profile.role==='salesperson'?'salesPortal':fulfilmentWorkspace?'fulfilmentPortal':'financeWorkspace')}</span><div className="header-tools"><span className="connection-status"><span className={`sync-dot ${connected?'':'offline'}`}/>{t(connected?'connectedUpdates':'autoRefresh')}</span><SearchCentre scope={scope}/><Notifications scope={scope} role={profile.role}/><Preferences/></div></header>{profile.role!=='admin'&&salesDay.data?.required&&!salesDay.data.workday_started&&<WorkdayCheckInNotice profile={profile} day={salesDay.data} refresh={()=>void salesDay.refetch()}/>}<Routes><Route path="/account/profile" element={<MyProfile profile={profile} scope={scope}/>}/><Route path="/account/password" element={<PasswordSetup/>}/><Route path="/system-guide" element={<SystemGuide profile={profile}/>}/><Route path="/" element={<Navigate to={home} replace/>}/><Route path="/admin" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminDashboard scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/modules/:moduleId" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminFrameworkModule scope={scope}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/production" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminProductionOverview scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/finance" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminFinanceOverview scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/sales" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminSalesOverview scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/hr" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminHROverview scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/approvals" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminApprovalCentre scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/reports" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminExecutiveReports scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/audit" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminAuditActivity scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/users" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminUserManagement scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/roles" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><AdminRoleManagement scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/sales/work-report/full-time" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><FullTimeWorkReport scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/sales/work-report/part-time" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><PartTimeWorkReport scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/sales/application/full-time" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><FullTimeApplicationApproval scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/admin/sales/application/part-time" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><PartTimeApplicationApproval scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/sales" element={salesWorkspace?<Dashboard scope={scope} profile={profile}/>:<Navigate to={home} replace/>}/><Route path="/sales-ops" element={salesWorkspace||fulfilmentWorkspace?<SalesOperations scope={scope} profile={profile}/>:<Navigate to={home} replace/>}/><Route path="/my-requests" element={salesWorkspace?<Suspense fallback={<Loading/>}><FinanceRouter scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/dashboard" element={profile.role==='admin'?<Navigate to="/admin" replace/>:salesWorkspace?<Dashboard scope={scope} profile={profile}/>:<Navigate to="/finance" replace/>}/><Route path="/payments" element={['admin','finance_officer'].includes(profile.role)?<Navigate to={financePath('payments')} replace/>:<Navigate to={home} replace/>}/><Route path="/hr/*" element={hrWorkspace?<Suspense fallback={<Loading/>}><HRPortal scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/finance/*" element={profile.role==='salesperson'?<Navigate to={`/my-requests${location.search}`} replace/>:['admin','finance_officer','cashier'].includes(profile.role)?<Suspense fallback={<Loading/>}><FinanceRouter scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/><Route path="/production" element={profile.role==='admin'||profile.role==='finance_officer'||profile.role==='logistics_manager'?<Production scope={scope} profile={profile}/>:<Navigate to={home} replace/>}/><Route path="/logistics-dashboard" element={fulfilmentWorkspace||profile.role==='admin'?<Logistics scope={scope} desk initial="overview"/>:<Navigate to={home} replace/>}/><Route path="/orders" element={fulfilmentWorkspace?<Logistics scope={scope} desk initial="intake"/>:salesWorkspace?<Records section="orders" scope={scope} profile={profile}/>:<Navigate to={home} replace/>}/><Route path="/inventory" element={fulfilmentWorkspace||profile.role==='admin'?<Logistics scope={scope} desk initial="inventory"/>:<Navigate to={home} replace/>}/><Route path="/logistics" element={profile.role==='admin'||fulfilmentWorkspace?<Logistics scope={scope} desk initial="deliveries"/>:<Navigate to={home} replace/>}/><Route path="/visits" element={salesWorkspace?<Visits scope={scope} profile={profile}/>:<Navigate to={home} replace/>}/><Route path="/field" element={salesWorkspace?<FieldTravel scope={scope} profile={profile}/>:<Navigate to={home} replace/>}/><Route path="/staffs" element={profile.role==='admin'?<PeoplePerformance scope={scope} profile={profile}/>:<Navigate to={home} replace/>}/><Route path="/people" element={profile.role==='admin'?<Navigate to="/staffs" replace/>:<Navigate to={home} replace/>}/><Route path="/staff" element={profile.role==='admin'?<Navigate to="/staffs" replace/>:<Navigate to={home} replace/>}/><Route path="/plans" element={salesWorkspace?<FieldTravel scope={scope} profile={profile} initial="itineraries"/>:<Navigate to={home} replace/>}/><Route path="/expenses" element={salesWorkspace?<FieldTravel scope={scope} profile={profile} initial="requests"/>:<Navigate to={home} replace/>}/><Route path="/reporting" element={profile.role==='admin'?<Suspense fallback={<Loading/>}><Reports scope={scope} profile={profile}/></Suspense>:<Navigate to={home} replace/>}/>{sections.slice(1).filter(([key])=>!['finance','payments','production','logistics','inventory','logisticsDashboard','orders','salesOpsTitle','visits','reporting','field','people','staff','plans','expenses'].includes(key)).map(([key])=><Route key={key} path={`/${key}`} element={(!salesWorkspace&&!fulfilmentWorkspace)||(['staff','audit'].includes(key)&&profile.role!=='admin')||fulfilmentWorkspace&&!deskSections.includes(key)?<Navigate to={home} replace/>:key==='reports'&&profile.role==='admin'?<Suspense fallback={<Loading/>}><AllSalesWorkReports scope={scope} profile={profile}/></Suspense>:<Records key={key} section={key} scope={scope} profile={profile}/>}/>)}<Route path="*" element={<Navigate to={home} replace/>}/></Routes><ChatWidget scope={scope} profile={profile}/><nav className="phone-tabs" aria-label={t('primaryNavigation')}>{profile.role==='admin'?<><NavLink end to="/admin"><ShieldCheck size={19}/><span>Executive</span></NavLink><DynamicButton type="button" className="phone-more" aria-label="Open company framework" onClick={()=>setOpen(true)}><Menu size={19}/><span>Framework</span></DynamicButton></>:hrWorkspace?<NavLink end to="/hr"><Users size={19}/><span>{t('hrPortal')}</span></NavLink>:financialWorkspace?profile.role==='cashier'?<NavLink to="/finance/cashier"><Banknote size={19}/><span>{t('cashierDesk')}</span></NavLink>:financePages.filter(([key])=>["dashboard","expenses","cashbook","payments","disbursements","payroll"].includes(key)).map(([key,label,Icon])=><NavLink end key={key} to={financePath(key)}><Icon size={19}/><span>{t(label)}</span></NavLink>):sections.filter(([key])=>(fulfilmentWorkspace?['logisticsDashboard','orders','logistics','inventory','production','clients','products']:['dashboard','visits','orders','clients']).includes(key)).map(([key,Icon])=><NavLink key={key} to={key==='salesOpsTitle'?'/sales-ops':key==='field'?'/field':key==='reporting'?'/reporting':key==='logisticsDashboard'?'/logistics-dashboard':key==='orders'&&fulfilmentWorkspace?'/orders':key==='logistics'&&fulfilmentWorkspace?'/logistics':key==='inventory'?'/inventory':`/${key}`}><Icon size={19}/><span>{label(key)}</span></NavLink>)}{profile.role!=='admin'&&<DynamicButton type="button" className="phone-more" aria-label={t('moreNavigation')} onClick={()=>setOpen(true)}><Menu size={19}/><span>{t('moreNavigation')}</span></DynamicButton>}</nav></div></div>;

}

function WorkdayCheckInNotice({profile,day,refresh}:{profile:Profile;day:Row;refresh:()=>void}){

 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [consentChecked,setConsentChecked]=useState(false);const canClockIn=day.clockin_available===true;const sales=profile.role==='salesperson';const reason=String(day.clockin_reason??'');const availability=canClockIn?'Check in is available now. You can continue using the system either way.':reason==='employeeRecordMissing'?'HR needs to add your employee record before you can check in.':reason==='employeeRecordInactive'?'Your employee record is inactive. Ask HR to reactivate it.':reason==='alreadyReviewed'?'Today’s workday is already closed. Your recorded hours remain with HR.':reason==='nonWorkingDay'?'Today is marked as a holiday or non-working day.':reason==='beforeCheckinTime'?'Check-in opens at 8:00 AM Nairobi time.':reason==='outsideWorkingHours'?'Apply the latest check-in migration to allow check-in after scheduled hours.':'Check-in is not available right now. You can continue using the system.';const consent=day.location_consent===true;

 const checkIn=async()=>{setBusy(true);setMessage('');try{if(sales){const locationConsent=consent||consentChecked;if(!consent&&consentChecked)await rpc('employee_location_consent',{p_granted:true,p_version:'charm-location-policy-2026-12'});const workdayId=await rpc<number>('start_workday');const currentStatus=await rpc<Row>('employee_workday_status');if(currentStatus.ended_at){setMessage('Workday checked in. Scheduled hours have ended, so location tracking is off.');}else if(locationConsent&&navigator.geolocation){await rpc('employee_location_sharing',{p_enabled:true});try{const gps=await captureLocation();await rpc('location_batch',{p_workday:Number(workdayId),p_points:[{latitude:gps.latitude,longitude:gps.longitude,accuracy_m:gps.accuracy_m,submission_key:crypto.randomUUID(),recorded_at:new Date().toISOString()}]});setMessage('Route started. Live location is sharing until the scheduled end of the workday.');}catch(error){setMessage(`Route started, but its first GPS point could not be saved: ${error instanceof Error?error.message:'GPS unavailable'}. Keep this page open and check location permission.`);}}else{setMessage('Workday started. Location sharing is optional and can be enabled from Daily Routes.');}}else{await rpc('employee_clock_in');setMessage('Workday started.');}refresh();}catch(error){setMessage(error instanceof Error?error.message:'Could not start the workday.');}finally{setBusy(false);}};

 return <aside className="workday-checkin-notice" aria-label="Workday check-in"><div><strong>{sales?"Start today's sales route":'Check in for today'}</strong><span>{availability}</span>{sales&&!consent&&<label className="workday-location-consent"><input type="checkbox" checked={consentChecked} onChange={event=>setConsentChecked(event.target.checked)}/>I agree to share my GPS location from route check-in until I end my workday. I can withdraw consent at any time.</label>}{message&&<small role="status">{message}</small>}</div><DynamicButton type="button" className="primary" disabled={!canClockIn||busy||(sales&&!consent&&!consentChecked)} onClick={()=>void checkIn()}><Play size={15}/>{busy?'Starting...':sales?'Start route & tracking':'Check in'}</DynamicButton></aside>;

}

function SidebarItineraryNavigation({onNavigate}:{onNavigate:()=>void}){

 const {t}=usePreferences();

 return <div className="nav-group itinerary-nav-group"><details open><summary><RouteIcon size={19}/><span>{t('itinerary')}</span></summary>

  <div className="itinerary-nav-children"><NavLink to="/plans?tab=itineraries" onClick={onNavigate}><CalendarDays size={17}/>{t('fieldItineraries')}</NavLink>

  <NavLink to="/expenses?tab=requests" onClick={onNavigate}><Receipt size={17}/>{t('fieldRequests')}</NavLink>

  <NavLink to="/plans?tab=tripTracking" onClick={onNavigate}><MapPin size={17}/>{t('tripTracking')}</NavLink></div>

 </details></div>;

}

function Records({section,scope,profile}:{section:string;scope:string;profile:Profile}){

 const {t,language}=usePreferences();const [page,setPage]=useState(1);const [search,setSearch]=useState('');const [params,setParams]=useSearchParams();const [status,setStatus]=useState(params.get('status')??'');const [owner,setOwner]=useState(params.get('staff')??'');const [date,setDate]=useState('');const debounced=useDebounce(search);const [form,setForm]=useState<string|null>(null);const [review,setReview]=useState<{row:Row;action:string}|null>(null);const [detail,setDetail]=useState<Row|null>(null);const [toast,setToast]=useState('');const [contractPreview,setContractPreview]=useState<Row|null>(null);const qc=useQueryClient();

 const q=useQuery({queryKey:[scope,'records',section,page,debounced,status,date,owner,params.get('attention')],refetchInterval:30000,queryFn:async()=>{const result=await list(section,page,debounced,status,date,owner|| (section==='balances'&&profile.role==='salesperson'?String(profile.id):''),params.get('attention')??'');const enriched=await enrich(result.rows);if(section!=='products')return {...result,rows:enriched};const {data,error}=await supabase!.rpc('product_price_book');if(error)throw new Error(error.message);const book=new Map(((data as Row[])??[]).map(bookRow=>[bookRow.product_id,bookRow]));return {...result,rows:enriched.map(row=>({...row,...(book.get(row.id)??{})}))};}});

 const staff=useQuery({queryKey:[scope,'staff-filter'],enabled:profile.role==='admin',queryFn:async()=>{const {data,error}=await supabase!.from('users').select('id,name').order('id').limit(100);if(error)throw new Error(error.message);return data as Row[];}});

 const requested=params.get('record');

 const detailQuery=useQuery({queryKey:[scope,'record-live',section,detail?.id],enabled:!!detail&&!form&&!review&&section!=='staff',refetchInterval:30000,queryFn:async()=>{const row=await listRecord(section,String(detail!.id));return (await enrich([row]))[0];}});

 useEffect(()=>{if(detailQuery.data)setDetail(detailQuery.data);},[detailQuery.data]);

 useEffect(()=>{if(!requested||!/^\d+$/.test(requested))return;let active=true;listRecord(section,requested).then(async row=>{const named=await enrich([row]);if(active)setDetail(named[0]);}).catch(error=>{if(active)setToast(t(error.message==='notFound'?'notFound':'genericError'));});return()=>{active=false;};},[section,requested,scope]);

 const closeDetail=()=>{setDetail(null);const next=new URLSearchParams(params);next.delete('record');setParams(next,{replace:true});};

 if(section==='payments')return <Navigate to={financePath('payments')} replace/>;if(section==='routes'&&profile.role==='salesperson')return <DailyRoutes scope={scope} profile={profile}/>;

 const pageAmount=q.data?.rows.reduce((sum,r)=>{try{return sum+cents(String(r.total??r.amount??r.budget??'0'));}catch{return sum;}},0n)??0n;

 const refresh=()=>{qc.invalidateQueries({queryKey:[scope]});setToast(t('saved'));setTimeout(()=>setToast(''),4000);};

const create=(profile.role==='admin'?['clients','orders','payments','products','staff']:profile.role==='salesperson'?['clients','orders','payments','visits','plans','expenses']:[]).includes(section);

 const start=()=>{setDetail(null);setForm(section);};

 const deleteOrder=async(row:Row)=>{if(!window.confirm(t('deleteOrderConfirm')))return;try{const paths=await rpc<string[]>('admin_delete_order',{p_id:Number(row.id),p_prepare:true});if(paths?.length){const {error}=await supabase!.storage.from('charm-private').remove(paths);if(error)throw error;}await rpc('admin_delete_order',{p_id:Number(row.id),p_prepare:false});refresh();}catch(error){const message=error instanceof Error?error.message:'';setToast(t(message==='orderHasFinancialHistory'?'orderHasFinancialHistory':message==='forbidden'?'forbidden':'genericError'));}};

 const deletePayment=async(row:Row)=>{if(!window.confirm(t('confirmPermanentPaymentDelete')))return;try{const proofPath=await rpc<string|null>('admin_delete_customer_payment',{p_id:Number(row.id),p_prepare:true});if(proofPath){const {error}=await supabase!.storage.from('charm-private').remove([proofPath]);if(error)throw error;}await rpc('admin_delete_customer_payment',{p_id:Number(row.id),p_prepare:false});refresh();}catch(error){const message=error instanceof Error?error.message:'';setToast(t(message==='paymentImmutable'?'paymentImmutable':message==='forbidden'?'forbidden':'genericError'));}};

 const render=(key:string,value:any)=>{if(value===null||value===undefined)return '—';if(key==='status'||key==='role')return <Status value={value}/>;if(key==='lifecycle_status')return <span className={`badge ${value??'active'}`}>{t(value??'active')}</span>;if(typeof value==='boolean')return key==='needs_review'?(value?<Status value="flagged"/>:'—'):t(value?'yes':'no');if(key==='client_id'&&q.data?.rows)return value;if(['outcome','action','entity'].includes(key))return t(value);if(key.endsWith('_at'))return formatBusinessDateTime(value,language);if(key==='margin_percent')return `${value}%`;if(key==='pricing_flags')return value?.length?value.map((flag:string)=>t(`flag_${flag}`)).join(' · '):'—';return String(value);};

 return <main className="content"><div className="page-heading"><div><span className="eyebrow">CHARM KENYA</span><h1>{t(section)}</h1><p>{t(`${section}Intro`)}</p></div>{create&&<DynamicButton className="primary" onClick={start}><Plus size={18}/>{t(section==='staff'?'addStaff':'create')}</DynamicButton>}{section==='routes'&&profile.role==='salesperson'&&<DynamicButton className="primary" onClick={()=>setForm('start')}>{t('start')}</DynamicButton>}</div>{section==='products'&&<div className="notice">{t('sourceHint')}</div>}{section==='routes'&&<div className="notice">{t('gpsHint')}</div>}<div className="handover-note"><span className="sync-dot"/><p>{t(section==='orders'?'logisticsOrderApprovalHint':profile.role==='admin'?'adminHandoverHint':'handoverHint')}</p></div>{toast&&<div role="status" className="notice">{toast}</div>}{q.data&&q.data.rows.length>0&&['orders','payments','balances','plans','expenses'].includes(section)&&<div className="page-snapshot"><div><span className="eyebrow">{t('filteredResults')}</span></div><div><span>{t('matchingRecords')}</span><strong>{q.data.count}</strong></div>{['orders','payments','plans','expenses','balances'].includes(section)&&<div><span>{t('pageValue')}</span><strong>{formatMoney(decimal(pageAmount),language)}</strong></div>}{['orders','payments','plans','expenses','reports'].includes(section)&&<div><span>{t('pagePending')}</span><strong>{q.data.rows.filter(r=>r.status==='pending').length}</strong></div>}</div>}<section className="card records"><div className="toolbar"><div className="search"><Search size={18}/><input aria-label={t('search')} placeholder={t('search')} value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></div>{profile.role==='admin'&&['clients','orders','payments','balances','visits','plans','expenses','reports','routes'].includes(section)&&<select aria-label={t('staffFilter')} value={owner} onChange={e=>{setOwner(e.target.value);setPage(1);}}><option value="">{t('allStaff')}</option>{staff.data?.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select>}{['orders','payments','plans','expenses','reports','clients'].includes(section)&&<select aria-label={t('status')} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">{t('all')}</option>{(section==='clients'?['active','prospective','declined']:section==='orders'?['pending','confirmed','rejected','cancelled']:section==='payments'?['pending','verified','rejected']:['pending','approved','rejected']).map(s=><option key={s} value={s}>{t(s)}</option>)}</select>}{['routes','plans','expenses','reports'].includes(section)&&<input type="date" aria-label={t('date')} value={date} onChange={e=>{setDate(e.target.value);setPage(1);}}/>}</div>{q.isPending?<Loading/>:q.isError?<ErrorNotice error={q.error} retry={()=>q.refetch()}/>:q.data.rows.length===0?<div className="state"><Package size={36}/><h3>{t('empty')}</h3><p>{t('emptyHint')}</p></div>:section==='staff'?<TeamCards rows={q.data.rows} scope={scope} onSelect={setDetail}/>:<><RecordCards section={section} rows={q.data.rows} onSelect={setDetail} onContract={section==='orders'?setContractPreview:undefined} onDelete={section==='orders'&&profile.role==='admin'?row=>void deleteOrder(row):undefined} onDeletePayment={section==='payments'&&profile.role==='admin'?row=>void deletePayment(row):undefined}/>{!['products','orders'].includes(section)&&<div className="table-wrap desktop-records"><table><thead><tr>{columns[section].map(c=><th key={c}>{t(c)}</th>)}<th>{t('actions')}</th></tr></thead><tbody>{q.data.rows.map(row=><tr key={row.id}>{columns[section].map(c=><td key={c}>{c==='status'&&row.production_required?<><Status value={String(row[c])}/><Status value="underProduction"/></>:c==='financial_status'?<Status value={settlement(row)}/>:c==='contract_status'?<span className={`badge ${row[c]??'draft'}`}>{t(contractStatusKey(row[c]??'draft'))}</span>:c==='client_id'?(row._client??`#${row[c]}`):['salesperson_id','submitted_by','actor_id'].includes(c)?(row._people?.[row[c]]??`#${row[c]}`):render(c,row[c])}</td>)}<td><div className="row-actions"><DynamicButton className="text-button" onClick={()=>setDetail(row)}>{t('details')}</DynamicButton>{profile.role==='admin'&&section==='clients'&&<DynamicButton onClick={()=>{setDetail(row);setForm('assign');}}>{t('assign')}</DynamicButton>}{profile.role==='admin'&&section==='products'&&<DynamicButton onClick={()=>{setDetail(row);setForm('price');}}>{t('price')}</DynamicButton>}{profile.role==='admin'&&section==='payments'&&['pending','rejected'].includes(String(row.status))&&<DynamicButton type='button' className='danger-button' onClick={()=>void deletePayment(row)}>{t('deletePayment')}</DynamicButton>}{profile.role==='admin'&&row.status==='pending'&&['orders','payments','plans','expenses','reports'].includes(section)&&<><DynamicButton onClick={()=>setReview({row,action:section==='orders'?'confirm':section==='payments'?'verify':'approve'})}>{t(section==='orders'?'confirm':section==='payments'?'verify':'approve')}</DynamicButton><DynamicButton className="text-button" onClick={()=>setReview({row,action:'reject'})}>{t('reject')}</DynamicButton></>}</div></td></tr>)}</tbody></table></div>}</>}<div className="pagination"><span>{t('page')} {page} · {q.data?.count??0}</span><DynamicButton disabled={page===1||q.isFetching} onClick={()=>setPage(page-1)}>{t('previous')}</DynamicButton><DynamicButton disabled={page*20>=(q.data?.count??0)||q.isFetching} onClick={()=>setPage(page+1)}>{t('next')}</DynamicButton></div></section>{form==='orders'?<OrderEditor scope={scope} profile={profile} row={detail} onClose={()=>{setForm(null);setDetail(null);}} onSaved={()=>{setForm(null);setDetail(null);refresh();}}/>:form&&<RecordForm kind={form} scope={scope} profile={profile} row={detail} onClose={()=>{setForm(null);setDetail(null);}} onSaved={()=>{setForm(null);setDetail(null);refresh();}}/>}{review&&<ReviewDialog section={section} scope={scope} row={review.row} action={review.action} onClose={()=>{setReview(null);closeDetail();}} onSaved={()=>{setReview(null);closeDetail();refresh();}}/>}{detail&&!form&&section==='staff'&&<StaffDetail row={detail} scope={scope} currentUserId={profile.id} canEditPhoto={profile.role==='admin'||Number(detail.id)===profile.id} onClose={closeDetail} onSaved={refresh}/ >}{detail&&!form&&section!=='staff'&&<DetailDialog section={section} row={detail} scope={scope} profile={profile} onClose={closeDetail} onSaved={refresh} onEdit={kind=>setForm(kind)} onReview={action=>{setDetail(null);setReview({row:detail,action});}} />}{contractPreview&&<ContractPreview orderId={Number(contractPreview.id)} scope={scope} order={contractPreview} onClose={()=>setContractPreview(null)}/>}</main>;

}
