import { NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3, Boxes, ChevronDown, Factory, Gauge, History, KeyRound, Package, PackageCheck,
  Settings, ShieldCheck, Users, UsersRound, Wallet, Warehouse, Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { adminFramework, type AdminFrameworkNode } from './adminFramework';
import { usePreferences } from './i18n';

const icons: Record<string, LucideIcon> = {
  settings: Settings, factory: Factory, warehouse: Warehouse, package: Package,
  boxes: Boxes, wrench: Wrench, 'package-check': PackageCheck,
  wallet: Wallet, users: Users, 'users-round': UsersRound, key: KeyRound,
};

// Map node id → i18n key. Unmapped nodes fall back to node.label (English).
const nodeKey: Record<string, string> = {
  settings:'settings', production:'production', accounts:'accounts', finance:'finance', sales:'salesNav', hr:'hr',
  'raw-material-warehouse':'rawMaterialWarehouse','raw-materials':'rawMaterials',
  'raw-material-classification':'classification','raw-material-warehousing':'warehousing',
  'raw-material-outbound':'warehouseOutbound','raw-material-inventory':'inventory',
  'outer-packaging':'outerPackaging','outer-packaging-categories':'allCategories',
  'outer-packaging-warehousing':'warehousing','outer-packaging-outbound':'warehouseOutbound',
  'outer-packaging-inventory':'inventory','production-operations':'production',
  'production-plans':'productionPlan','product-production-plans':'productionPlanEach',
  'production-completed':'productionCompleted','production-completed-quantity':'completedQuantity',
  'device-management':'deviceManagement','maintenance-renovation':'maintenanceRenovation',
  'maintenance-renovation-completed':'completed','maintenance-renovation-unfinished':'unfinished',
  'periodic-maintenance':'periodicMaintenance','periodic-maintenance-completed':'completed',
  'periodic-maintenance-unfinished':'unfinished','new-equipment-procurement':'newEquipmentProcurement',
  'new-equipment-approval':'procurementApproval','new-equipment-completed':'procurementCompleted',
  'finished-goods-warehouse':'finishedGoodsWarehouse',
  'finished-product-classification':'finishedProductClassification',
  'finished-products-by-category':'finishedProductsByCategory',
  'finance-main':'finance','finance-sales-management':'salesManagement',
  'finance-store':'store','finance-wholesaler':'wholesaler','finance-agent':'agent',
  'store-original-delivery-note':'originalDeliveryNote','store-delivery-receipt-filing':'deliveryReceiptFiling',
  'wholesaler-original-delivery-note':'originalDeliveryNote','wholesaler-delivery-receipt-filing':'deliveryReceiptFiling',
  'agent-original-delivery-note':'originalDeliveryNote','agent-delivery-receipt-filing':'deliveryReceiptFiling',
  'warehousing-outbound':'warehousingAndOutbound','purchase-application-review':'purchaseApplicationReview',
  'purchase-pass':'pass','purchase-not-passed':'notPassed','purchase-completed':'procurementCompleted',
  'outbound-application':'outboundApplication','sample-application-review':'sampleApplicationReview',
  'sample-pass':'pass','sample-not-passed':'notPassed','sample-completed':'completed',
  'sample-details':'details','sample-delivery-acknowledgement':'deliveryNoteAcknowledgement',
  'order-application-review':'orderApplicationReview','order-pass':'pass',
  'order-not-passed':'notPassed','order-completed':'completed','order-details':'details',
  'order-delivery-acknowledgement':'deliveryNoteAcknowledgement',
  'cashier':'cashier','cashier-reports':'report','cashier-data-table':'dataTable',
  'sales-management-system':'salesManagementSystem','monthly-sales-report':'monthlySalesReport',
  'payroll-sheet':'payrollSheet','monthly-payroll-sheet':'monthlyPayrollSheet',
  'payroll-record-retention':'payrollRecordRetention',
  'sales-team':'sales','full-time-sales':'fullTimeSales','part-time-sales':'partTimeSales',
  'sales-revenue':'salesRevenue','sales-orders':'orders','sales-order-review':'ordersAwaitingReview',
  'full-time-declaration':'declare','full-time-application-approval':'applicationApproval',
  'full-time-travel-request':'dailyTravelExpenseRequest','full-time-itinerary':'routeReportsAndTracking','full-time-itinerary-list':'fieldItineraries','full-time-trip-tracking':'tripTracking',
  'full-time-travel-history':'fieldHistory',
  'full-time-report':'dailyWorkReport','full-time-work-report':'workReport',
  'part-time-declaration':'declare','part-time-application-approval':'applicationApproval',
  'part-time-travel-request':'dailyTravelExpenseRequest','part-time-itinerary':'routeReportsAndTracking','part-time-itinerary-list':'fieldItineraries','part-time-trip-tracking':'tripTracking','part-time-travel-history':'fieldHistory',
  'part-time-report':'dailyWorkReport','part-time-work-report':'workReport',
  'customers':'customers','cooperating-clients':'cooperatingClients',
  'cooperating-agents':'agent','cooperating-agents-info':'customerInformation',
  'cooperating-agents-contracts':'contractFiles','cooperating-wholesalers':'wholesaler',
  'cooperating-wholesalers-info':'customerInformation','cooperating-wholesalers-contracts':'contractFiles',
  'cooperating-stores':'store','cooperating-stores-info':'customerInformation',
  'cooperating-stores-contracts':'contractFiles','potential-customers':'potentialCustomers',
  'potential-agents':'agent','potential-agents-info':'customerInformation',
  'potential-agents-follow-up':'followUpRegistration','potential-wholesalers':'wholesaler',
  'potential-wholesalers-info':'customerInformation','potential-wholesalers-follow-up':'followUpRegistration',
  'potential-stores':'store','potential-stores-info':'customerInformation',
  'potential-stores-follow-up':'followUpRegistration','rejected-customers':'rejectedCustomers',
  'rejected-agents':'agent','rejected-agents-info':'customerInformation',
  'rejected-wholesalers':'wholesaler','rejected-wholesalers-info':'customerInformation',
  'rejected-stores':'store','rejected-stores-info':'customerInformation',
  'personnel-management':'personnelManagement','administrative-rank':'administrativeRank',
  'personnel-file':'personnelFile','employment-contract':'employmentContract',
  'work-management':'workManagement','attendance':'attendance',
  'attendance-registration':'attendanceRegistration','performance':'performance',
  'monthly-performance-evaluation':'monthlyPerformanceEvaluation',
  'rewards-punishments':'rewardsPunishments',
  'rewards-punishments-retention':'rewardsPunishmentsRetention',
};

const workflowTone: Record<string, 'pink' | 'blue' | 'green'> = {
  'full-time-travel-request':'pink','part-time-travel-request':'pink',
  'full-time-itinerary':'blue','full-time-itinerary-list':'blue','full-time-trip-tracking':'blue','full-time-travel-history':'blue',
  'part-time-itinerary':'blue','part-time-itinerary-list':'blue','part-time-trip-tracking':'blue','part-time-travel-history':'blue',
  'full-time-report':'green','full-time-work-report':'green','part-time-report':'green','part-time-work-report':'green',
};

function hasCurrentRoute(node: AdminFrameworkNode, pathname: string, search: string): boolean {
  if (node.to) {
    const [target, query] = node.to.split('?');
    const targetTab = new URLSearchParams(query ?? '').get('tab');
    const currentTab = new URLSearchParams(search).get('tab');
    if ((pathname === target || (target !== '/admin' && target !== '/' && pathname.startsWith(`${target}/`))) && (!targetTab || targetTab === currentTab) && (!query || !new URLSearchParams(query).has('warehouse') || new URLSearchParams(query).get('warehouse') === new URLSearchParams(search).get('warehouse'))) return true;
  }
  return (node.children ?? []).some(child => hasCurrentRoute(child, pathname, search));
}

function TreeNode({ node, depth = 0, pathname, search }: { node: AdminFrameworkNode; depth?: number; pathname: string; search: string }) {
  const { t } = usePreferences();
  const label = nodeKey[node.id] ? t(nodeKey[node.id]) : node.label;
  if (node.children?.length) {
    const Icon = node.icon ? icons[node.icon] : undefined;
    return (
      <details className={`admin-tree-branch admin-tree-depth-${Math.min(depth, 4)}${workflowTone[node.id] ? ` admin-tree-tone-${workflowTone[node.id]}` : ''}`} open={hasCurrentRoute(node, pathname, search)}>
        <summary>
          <ChevronDown className="admin-tree-chevron" size={14} />
          {Icon && <Icon className="admin-tree-icon" size={16} />}
          <span>{label}</span>
        </summary>
        <div className="admin-tree-children">
          {node.children.map(child => <TreeNode key={child.id} node={child} depth={depth + 1} pathname={pathname} search={search} />)}
        </div>
      </details>
    );
  }
  return (
    <NavLink className={({ isActive }) => `admin-tree-link${workflowTone[node.id] ? ` admin-tree-tone-${workflowTone[node.id]}` : ''}${isActive && (!node.to?.includes('?tab=') || new URLSearchParams(search).get('tab') === new URLSearchParams(node.to.split('?')[1]).get('tab')) && (!node.to?.includes('warehouse=') || new URLSearchParams(search).get('warehouse') === new URLSearchParams(node.to.split('?')[1]).get('warehouse')) ? ' active' : ''}`} to={node.to ?? `/admin/modules/${node.id}`}>
      <span className="admin-tree-link-marker" />
      <span>{label}</span>
    </NavLink>
  );
}

export default function AdminNavigation() {
  const location = useLocation();
  const { t } = usePreferences();
  return (
    <div className="admin-navigation">
      <div className="admin-navigation-caption">{t('administratorFramework')}</div>
      <NavLink to="/admin" end className="admin-home-link">
        <Gauge size={17} />
        <span>{t('executiveDashboard')}</span>
      </NavLink>
      <div className="admin-navigation-caption admin-navigation-framework-caption">{t('companyStructure')}</div>
      {adminFramework.map(section => {
        const Icon = section.icon ? icons[section.icon] : undefined;
        const sectionLabel = nodeKey[section.id] ? t(nodeKey[section.id]) : section.label;
        return (
        <details key={section.id} className="admin-root-section" open={hasCurrentRoute(section, location.pathname, location.search)}>
            <summary>
              <ChevronDown className="admin-tree-chevron" size={14} />
              {Icon && <Icon size={17} className="admin-root-icon" />}
              <span>{sectionLabel}</span>
            </summary>
            <div className="admin-root-children">
              {(section.children ?? []).map(node => <TreeNode key={node.id} node={node} depth={0} pathname={location.pathname} search={location.search} />)}
            </div>
          </details>
        );
      })}
      <div className="admin-navigation-caption admin-navigation-framework-caption" style={{marginTop:'10px'}}>{t('managementSection')}</div>
      <NavLink to="/admin/approvals" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <ShieldCheck size={16}/><span>{t('approvalCentre')}</span>
      </NavLink>
      <NavLink to="/admin/reports" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <BarChart3 size={16}/><span>{t('executiveReports')}</span>
      </NavLink>
      <NavLink to="/admin/audit" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <History size={16}/><span>{t('auditActivity')}</span>
      </NavLink>
      <NavLink to="/admin/users" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <Users size={16}/><span>{t('userManagementTitle')}</span>
      </NavLink>
      <div className="admin-navigation-footnote">
        <ShieldCheck size={14} />
        <span>{t('centralOversightNote')}</span>
      </div>
    </div>
  );
}
