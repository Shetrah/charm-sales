import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, UsersRound, UserRoundCog } from 'lucide-react';
import type { Profile, Row } from './lib/data';
import { rpc, supabase } from './lib/supabase';
import { Loading, ErrorNotice } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';
import './admin-executive.css';

const ROLE_DESCRIPTIONS: Record<string, [string,string]> = {
  admin: ['Full system access. Can approve orders, manage users, review all departments, and access the central administration suite.','拥有完整系统权限，可审批订单、管理用户、查看各部门并使用管理中心。'],
  salesperson: ['Can submit orders, log field visits, record expenses, submit plans, and view their own performance data.','可提交订单、记录拜访、登记费用和计划，并查看个人业绩。'],
  finance_officer: ['Can review payments, manage finance requests, access the cashbook and payroll, and view financial reports.','可审核收款、处理财务申请、使用现金簿和工资管理并查看财务报告。'],
  logistics_manager: ['Can approve orders, manage deliveries, view inventory, and access the logistics workspace.','可审批订单、管理配送、查看库存并使用物流工作区。'],
  hr: ['Manages employee records, employment status, salary details, and monthly payroll preparation.','管理员工档案、雇佣状态和薪资，并准备月度工资单。'],
  cashier: ['Manages cashier operations and records approved payroll disbursements.','管理出纳工作并记录已批准的工资发放。'],
};

type CapabilityKey =
  | 'submitOrders'
  | 'approveOrders'
  | 'reviewPayments'
  | 'financeRequests'
  | 'productionAccess'
  | 'hrAccess'
  | 'adminAccess'
  | 'location_tracking.view_live'
  | 'location_tracking.view_history'
  | 'location_tracking.manage_settings';

type Capability = 'yes' | 'no' | 'partial';

const CAPABILITY_MATRIX: Record<string, Record<CapabilityKey, Capability>> = {
  admin: {
    submitOrders: 'yes',
    approveOrders: 'yes',
    reviewPayments: 'yes',
    financeRequests: 'yes',
    productionAccess: 'yes',
    hrAccess: 'yes',
    adminAccess: 'yes',
    'location_tracking.view_live': 'no',
    'location_tracking.view_history': 'no',
    'location_tracking.manage_settings': 'no',
  },
  salesperson: {
    submitOrders: 'yes',
    approveOrders: 'no',
    reviewPayments: 'no',
    financeRequests: 'no',
    productionAccess: 'no',
    hrAccess: 'no',
    adminAccess: 'no',
    'location_tracking.view_live': 'no',
    'location_tracking.view_history': 'no',
    'location_tracking.manage_settings': 'no',
  },
  finance_officer: {
    submitOrders: 'no',
    approveOrders: 'no',
    reviewPayments: 'yes',
    financeRequests: 'partial',
    productionAccess: 'no',
    hrAccess: 'no',
    adminAccess: 'no',
    'location_tracking.view_live': 'no',
    'location_tracking.view_history': 'no',
    'location_tracking.manage_settings': 'no',
  },
  logistics_manager: {
    submitOrders: 'partial',
    approveOrders: 'yes',
    reviewPayments: 'no',
    financeRequests: 'no',
    productionAccess: 'no',
    hrAccess: 'no',
    adminAccess: 'no',
    'location_tracking.view_live': 'no',
    'location_tracking.view_history': 'no',
    'location_tracking.manage_settings': 'no',
  },
  hr: { submitOrders: 'no', approveOrders: 'no', reviewPayments: 'no', financeRequests: 'no', productionAccess: 'no', hrAccess: 'yes', adminAccess: 'no', 'location_tracking.view_live':'no','location_tracking.view_history':'no','location_tracking.manage_settings':'no' },
  cashier: { submitOrders: 'no', approveOrders: 'no', reviewPayments: 'yes', financeRequests: 'partial', productionAccess: 'no', hrAccess: 'no', adminAccess: 'no', 'location_tracking.view_live':'no','location_tracking.view_history':'no','location_tracking.manage_settings':'no' },
};

const CAPABILITY_LABELS: Record<CapabilityKey, string> = {
  submitOrders: 'capabilitySubmitOrders',
  approveOrders: 'capabilityApproveOrders',
  reviewPayments: 'capabilityReviewPayments',
  financeRequests: 'capabilityFinanceRequests',
  productionAccess: 'capabilityProduction',
  hrAccess: 'capabilityHr',
  adminAccess: 'capabilityAdmin',
  'location_tracking.view_live': 'capabilityLocationLive',
  'location_tracking.view_history': 'capabilityLocationHistory',
  'location_tracking.manage_settings': 'capabilityLocationSettings',
};

const CAPABILITY_KEYS = Object.keys(CAPABILITY_LABELS) as CapabilityKey[];
const LOCATION_CAPABILITY_KEYS: CapabilityKey[] = ['location_tracking.view_live','location_tracking.view_history','location_tracking.manage_settings'];

export default function AdminRoleManagement({ scope, profile: _profile }: { scope: string; profile: Profile }) {
  const { t, language } = usePreferences();
  const [selectedUser,setSelectedUser]=useState<Row|null>(null);
  const [nextRole,setNextRole]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [capabilities,setCapabilities]=useState<Record<string,boolean>>({});
  const [capabilitiesBusy,setCapabilitiesBusy]=useState(false);
  const [capabilitySaving,setCapabilitySaving]=useState(false);
  const q = useQuery({
    queryKey: [scope, 'admin-roles'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('team_directory')
        .select('id,name,email,role,active,staff_code,phone,territory,employment_type')
        .order('name');
      if (error) throw new Error(error.message);
      const counts: Record<string, number> = {};
      for (const r of (data ?? []) as Array<{ role: string; active:boolean }>) {
        if(r.active)counts[r.role] = (counts[r.role] ?? 0) + 1;
      }
      return {counts,users:(data??[]) as Row[]};
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const counts = q.data?.counts ?? {};
  const users=q.data?.users??[];
  async function saveRole(){
    if(!selectedUser||!nextRole||nextRole===selectedUser.role)return;
    setBusy(true);setError('');setMessage('');
    try{
      if(Number(selectedUser.id)===_profile.id&&nextRole!==selectedUser.role)throw new Error('selfRoleChange');
      await rpc('update_staff',{p_id:Number(selectedUser.id),p_name:String(selectedUser.name),p_phone:selectedUser.phone??null,p_territory:selectedUser.territory??null,p_role:nextRole,p_active:Boolean(selectedUser.active),p_staff_code:String(selectedUser.staff_code??''),p_employment_type:nextRole==='salesperson'?(selectedUser.employment_type??'full_time'):null});
      setMessage(t('userUpdated'));setSelectedUser({...selectedUser,role:nextRole});await q.refetch();
    }catch(e){setError(e instanceof Error&&e.message.includes('selfRoleChange')?t('cannotManageSelf'):e instanceof Error?e.message:t('staffProvisioningFailed'));}
    finally{setBusy(false);}
  }
  async function selectUser(user:Row){
    setSelectedUser(user);setNextRole(String(user.role));setError('');setMessage('');setCapabilitiesBusy(true);
    try{const saved=await rpc<Record<string,boolean>>('get_user_capabilities',{p_user_id:Number(user.id)});const defaults=CAPABILITY_MATRIX[String(user.role)]??CAPABILITY_MATRIX.salesperson;setCapabilities(Object.fromEntries(CAPABILITY_KEYS.map(key=>[key,saved?.[key]??(defaults[key]==='yes'||defaults[key]==='partial')])));}
    catch(e){setError(e instanceof Error?e.message:t('staffProvisioningFailed'));setCapabilities({});}
    finally{setCapabilitiesBusy(false);}
  }
  async function saveCapabilities(){
    if(!selectedUser)return;setCapabilitySaving(true);setError('');setMessage('');
    try{const ownAccount=Number(selectedUser.id)===_profile.id;const payload=ownAccount?Object.fromEntries(LOCATION_CAPABILITY_KEYS.map(key=>[key,!!capabilities[key]])):capabilities;await rpc('set_user_capabilities',{p_user_id:Number(selectedUser.id),p_capabilities:payload});setMessage(t('permissionsSaved'));}
    catch(e){setError(e instanceof Error?e.message:t('staffProvisioningFailed'));}
    finally{setCapabilitySaving(false);}
  }

  return (
    <main className="content admin-executive">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <Link to="/admin">{t('executiveDashboard')}</Link>{' / '}{t('roles')}
          </span>
          <h1><ShieldCheck size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />{t('roleManagementTitle')}</h1>
          <p>{t('roleManagementIntro')}</p>
        </div>
      </div>

      <section className="role-workspace">
        <header className="role-workspace-head">
          <div><span className="role-step">01</span><div><h2>{t('assignedUsers')}</h2><p>{t('roleAssignmentHint')}</p></div></div>
          <label className="role-user-picker">{t('users')}
            <select value={selectedUser?String(selectedUser.id):''} onChange={e=>{const user=users.find(row=>String(row.id)===e.target.value);if(user)void selectUser(user);}}>
              <option value="">{t('selectUser')}</option>
              {users.map(user=><option key={user.id} value={user.id}>{user.name} · {t(String(user.role))}{user.active?'':' · '+t('inactive')}</option>)}
            </select>
          </label>
        </header>
        {selectedUser&&<>
          <div className="role-selected-user">
            <div className="role-user-identity"><span className="role-user-avatar"><UsersRound size={20}/></span><div><strong>{selectedUser.name}</strong><small>{selectedUser.email} · {t(selectedUser.active?'active':'inactive')}</small></div></div>
            <div className="role-role-picker"><label>{t('role')}<select value={nextRole} onChange={e=>setNextRole(e.target.value)}>{Object.keys(CAPABILITY_MATRIX).map(role=><option key={role} value={role}>{t(role)}</option>)}</select></label><DynamicButton className="primary" disabled={busy||nextRole===selectedUser.role||!selectedUser.active} onClick={()=>void saveRole()}>{busy?t('saving'):t('changeRole')}</DynamicButton></div>
          </div>
          <div className="role-permission-head"><div><span className="role-step">02</span><div><h2>{t('capabilityMatrix')}</h2><p>{t('permissionsFor')}: <strong>{selectedUser.name}</strong></p></div></div><DynamicButton className="primary" disabled={capabilitySaving||capabilitiesBusy||!selectedUser.active} onClick={()=>void saveCapabilities()}>{capabilitySaving?t('saving'):t('savePermissions')}</DynamicButton></div>
          <div className="role-permission-grid">
            {CAPABILITY_KEYS.map(key=><label className={`role-permission-card ${capabilities[key]?'enabled':''}`} key={key}><span className="role-permission-icon">{capabilities[key]?'✓':'—'}</span><span className="role-permission-label">{t(CAPABILITY_LABELS[key])}</span><input type="checkbox" checked={!!capabilities[key]} disabled={capabilitiesBusy||!selectedUser.active} onChange={e=>setCapabilities(prev=>({...prev,[key]:e.target.checked}))}/></label>)}
          </div>
          {nextRole==='salesperson'&&<p className="role-employment-note">{t('employmentType')}: {t(selectedUser.employment_type==='part_time'?'partTime':'fullTime')}</p>}
        </>}
        {!selectedUser&&<div className="role-select-prompt"><UserRoundCog size={24}/><p>{t('selectUserToManage')}</p></div>}
        {(error||message)&&<div role={error?'alert':'status'} className={`notice ${error?'error':''}`}>{error||message}</div>}
      </section>

      <details className="role-reference">
        <summary>{t('roleSummary')} <span>{users.length} {t('users')}</span></summary>
        <div className="admin-dept-table-wrap"><table className="admin-dept-table"><thead><tr><th>{t('role')}</th><th>{t('activeUsers')}</th><th>{t('description')}</th></tr></thead><tbody>
          {Object.keys(CAPABILITY_MATRIX).map(role=><tr key={role}><td><span className={`admin-user-role-badge ${role}`}>{t(role)}</span></td><td>{counts[role]??0}</td><td style={{fontSize:11}}>{ROLE_DESCRIPTIONS[role]?.[language==='zh'?1:0]??'—'}</td></tr>)}
        </tbody></table></div>
      </details>
    </main>
  );
}
