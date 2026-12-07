export type AdminFrameworkNode = {
  id: string;
  label: string;
  to?: string;
  icon?: string;
  children?: AdminFrameworkNode[];
};

const moduleLink = (id: string) => `/admin/modules/${id}`;

/**
 * Administrator navigation transcribed from the supplied 工厂管理软件.xlsx.
 * The workbook's five top-level areas and their hierarchy are intentionally retained.
 * Existing application routes are reused only where the current source contains a
 * corresponding workflow. Unsupported functions remain explicit framework modules.
 */
export const adminFramework: AdminFrameworkNode[] = [
  {
    id: 'production', label: 'Production', icon: 'factory', to: '/admin/production', children: [
      {
        id: 'raw-material-warehouse', label: 'Raw Material Warehouse', icon: 'warehouse', children: [
          {
            id: 'raw-materials', label: 'Raw Materials', icon: 'package', children: [
              { id: 'raw-material-classification', label: 'Classification', to: '/production' },
              { id: 'raw-material-warehousing', label: 'Warehousing', to: '/production' },
              { id: 'raw-material-outbound', label: 'Warehouse Outbound', to: moduleLink('raw-material-outbound') },
              { id: 'raw-material-inventory', label: 'Inventory', to: '/production' },
            ],
          },
        ],
      },
      {
        id: 'outer-packaging', label: 'Outer Packaging', icon: 'boxes', children: [
          {
            id: 'outer-packaging-categories', label: 'All Categories', children: [
              { id: 'outer-packaging-warehousing', label: 'Warehousing', to: '/production' },
              { id: 'outer-packaging-outbound', label: 'Warehouse Outbound', to: moduleLink('outer-packaging-outbound') },
              { id: 'outer-packaging-inventory', label: 'Inventory', to: '/production' },
            ],
          },
        ],
      },
      {
        id: 'production-operations', label: 'Production', icon: 'factory', children: [
          { id: 'production-plans', label: 'Production Plan', children: [
            { id: 'product-production-plans', label: 'Production Plan for Each Product', to: '/production' },
          ] },
          { id: 'production-completed', label: 'Production Completed', children: [
            { id: 'production-completed-quantity', label: 'Completed Quantity and %', to: '/production' },
          ] },
        ],
      },
      {
        id: 'device-management', label: 'Device Management', icon: 'wrench', children: [
          { id: 'maintenance-renovation', label: 'Maintenance / Renovation Application', children: [
            { id: 'maintenance-renovation-completed', label: 'Completed', to: moduleLink('maintenance-renovation-completed') },
            { id: 'maintenance-renovation-unfinished', label: 'Unfinished', to: moduleLink('maintenance-renovation-unfinished') },
          ] },
          { id: 'periodic-maintenance', label: 'Periodic Maintenance Registration', children: [
            { id: 'periodic-maintenance-completed', label: 'Completed', to: moduleLink('periodic-maintenance-completed') },
            { id: 'periodic-maintenance-unfinished', label: 'Unfinished', to: moduleLink('periodic-maintenance-unfinished') },
          ] },
          { id: 'new-equipment-procurement', label: 'Procurement of New Equipment', children: [
            { id: 'new-equipment-approval', label: 'Procurement Approval', to: moduleLink('new-equipment-approval') },
            { id: 'new-equipment-completed', label: 'Procurement Completed', to: moduleLink('new-equipment-completed') },
          ] },
        ],
      },
      {
        id: 'finished-goods-warehouse', label: 'Finished Goods Warehouse', icon: 'package-check', children: [
          { id: 'finished-product-classification', label: 'Finished Product Classification', children: [
            { id: 'finished-products-by-category', label: 'Quantity of Finished Products by Category', to: '/inventory' },
          ] },
        ],
      },
    ],
  },
  {
    id: 'accounts', label: 'Accounts', icon: 'wallet', children: [
      {
        id: 'finance', label: 'Finance', to: '/admin/finance', children: [
          {
            id: 'finance-sales-management', label: 'Sales Management', children: [
              { id: 'finance-store', label: 'Store', children: [
                { id: 'store-original-delivery-note', label: 'Original Delivery Note', to: '/logistics' },
                { id: 'store-delivery-receipt-filing', label: 'Delivery Receipt Filing', to: '/logistics' },
              ] },
              { id: 'finance-wholesaler', label: 'Wholesaler', children: [
                { id: 'wholesaler-original-delivery-note', label: 'Original Delivery Note', to: '/logistics' },
                { id: 'wholesaler-delivery-receipt-filing', label: 'Delivery Receipt Filing', to: '/logistics' },
              ] },
              { id: 'finance-agent', label: 'Agent', children: [
                { id: 'agent-original-delivery-note', label: 'Original Delivery Note', to: '/logistics' },
                { id: 'agent-delivery-receipt-filing', label: 'Delivery Receipt Filing', to: '/logistics' },
              ] },
            ],
          },
          {
            id: 'warehousing-outbound', label: 'Warehousing and Outbound', children: [
              { id: 'purchase-application-review', label: 'Purchase Application / Review', children: [
                { id: 'purchase-pass', label: 'Pass', to: '/finance/purchases' },
                { id: 'purchase-not-passed', label: 'Not Passed', to: '/finance/purchases?status=rejected' },
                { id: 'purchase-completed', label: 'Procurement Completed', to: '/finance/goods_receipts' },
              ] },
              {
                id: 'outbound-application', label: 'Outbound Application', children: [
                  { id: 'sample-application-review', label: 'Sample Application / Review', children: [
                    { id: 'sample-pass', label: 'Pass', to: '/sales-ops?tab=samples' },
                    { id: 'sample-not-passed', label: 'Not Passed', to: '/sales-ops?tab=samples' },
                    { id: 'sample-completed', label: 'Completed', to: '/sales-ops?tab=samples' },
                    { id: 'sample-details', label: 'Details', to: '/sales-ops?tab=samples' },
                    { id: 'sample-delivery-acknowledgement', label: 'Delivery Note Acknowledgement', to: '/logistics' },
                  ] },
                  { id: 'order-application-review', label: 'Order Application / Review', children: [
                    { id: 'order-pass', label: 'Pass', to: '/orders?status=confirmed' },
                    { id: 'order-not-passed', label: 'Not Passed', to: '/orders?status=rejected' },
                    { id: 'order-completed', label: 'Completed', to: '/logistics' },
                    { id: 'order-details', label: 'Details', to: '/orders' },
                    { id: 'order-delivery-acknowledgement', label: 'Delivery Note Acknowledgement', to: '/logistics' },
                  ] },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'cashier', label: 'Cashier', children: [
          { id: 'cashier-reports', label: 'Reports', children: [
            { id: 'cashier-data-table', label: 'Data Table', to: '/reporting' },
          ] },
          { id: 'sales-management-system', label: 'Sales Management System', children: [
            { id: 'monthly-sales-report', label: 'Monthly Sales Report', to: '/reporting' },
          ] },
          { id: 'payroll-sheet', label: 'Payroll Sheet', children: [
            { id: 'monthly-payroll-sheet', label: 'Monthly Payroll Sheet', to: '/finance/payroll' },
          ] },
          { id: 'payroll-record-retention', label: 'Payroll Record Retention', to: '/finance/payroll' },
        ],
      },
    ],
  },
  {
    id: 'sales', label: 'Sales', icon: 'users', to: '/admin/sales', children: [
      {
        id: 'sales-team', label: 'Sales', children: [
          { id: 'full-time-sales', label: 'Full-Time Sales', children: [
            { id: 'full-time-declaration', label: 'Declare', children: [
              { id: 'full-time-application-approval', label: 'Application / Approval', to: '/admin/sales/application/full-time' },
            ] },
            { id: 'full-time-travel-request', label: 'Daily Travel Expense Request', to: '/expenses?tab=requests' },
            { id: 'full-time-itinerary', label: 'Route Reports & Tracking', children: [
              { id: 'full-time-itinerary-list', label: 'Itineraries', to: '/plans?tab=itineraries' },
              { id: 'full-time-trip-tracking', label: 'Trip Tracking', to: '/plans?tab=tripTracking' },
              { id: 'full-time-travel-history', label: 'History', to: '/plans?tab=history' },
            ] },
            { id: 'full-time-report', label: 'Daily Work Report', children: [
              { id: 'full-time-work-report', label: 'Work Report', to: '/reports' },
            ] },
          ] },
          { id: 'part-time-sales', label: 'Part-Time Sales', children: [
            { id: 'part-time-declaration', label: 'Declare', children: [
              { id: 'part-time-application-approval', label: 'Application / Approval', to: '/admin/sales/application/part-time' },
            ] },
            { id: 'part-time-travel-request', label: 'Daily Travel Expense Request', to: '/expenses?tab=requests' },
            { id: 'part-time-itinerary', label: 'Route Reports & Tracking', children: [
              { id: 'part-time-itinerary-list', label: 'Itineraries', to: '/plans?tab=itineraries' },
              { id: 'part-time-trip-tracking', label: 'Trip Tracking', to: '/plans?tab=tripTracking' },
              { id: 'part-time-travel-history', label: 'History', to: '/plans?tab=history' },
            ] },
            { id: 'part-time-report', label: 'Daily Work Report', children: [
              { id: 'part-time-work-report', label: 'Work Report', to: '/reports' },
            ] },
          ] },
        ],
      },
      {
        id: 'customers', label: 'Customer', children: [
          { id: 'cooperating-clients', label: 'Cooperating Clients', children: [
            { id: 'cooperating-agents', label: 'Agent', children: [
              { id: 'cooperating-agents-info', label: 'Customer Information', to: moduleLink('cooperating-agents-info') },
              { id: 'cooperating-agents-contracts', label: 'Contract Files', to: moduleLink('cooperating-agents-contracts') },
            ] },
            { id: 'cooperating-wholesalers', label: 'Wholesaler', children: [
              { id: 'cooperating-wholesalers-info', label: 'Customer Information', to: moduleLink('cooperating-wholesalers-info') },
              { id: 'cooperating-wholesalers-contracts', label: 'Contract Files', to: moduleLink('cooperating-wholesalers-contracts') },
            ] },
            { id: 'cooperating-stores', label: 'Store', children: [
              { id: 'cooperating-stores-info', label: 'Customer Information', to: moduleLink('cooperating-stores-info') },
              { id: 'cooperating-stores-contracts', label: 'Contract Files', to: moduleLink('cooperating-stores-contracts') },
            ] },
          ] },
          { id: 'potential-customers', label: 'Potential Customers', children: [
            { id: 'potential-agents', label: 'Agent', children: [
              { id: 'potential-agents-info', label: 'Customer Information', to: moduleLink('potential-agents-info') },
              { id: 'potential-agents-follow-up', label: 'Follow-Up Registration', to: '/visits?attention=followup' },
            ] },
            { id: 'potential-wholesalers', label: 'Wholesaler', children: [
              { id: 'potential-wholesalers-info', label: 'Customer Information', to: moduleLink('potential-wholesalers-info') },
              { id: 'potential-wholesalers-follow-up', label: 'Follow-Up Registration', to: '/visits?attention=followup' },
            ] },
            { id: 'potential-stores', label: 'Store', children: [
              { id: 'potential-stores-info', label: 'Customer Information', to: moduleLink('potential-stores-info') },
              { id: 'potential-stores-follow-up', label: 'Follow-Up Registration', to: '/visits?attention=followup' },
            ] },
          ] },
          { id: 'rejected-customers', label: 'Reject the Customer', children: [
            { id: 'rejected-agents', label: 'Agent', children: [
              { id: 'rejected-agents-info', label: 'Customer Information', to: moduleLink('rejected-agents-info') },
            ] },
            { id: 'rejected-wholesalers', label: 'Wholesaler', children: [
              { id: 'rejected-wholesalers-info', label: 'Customer Information', to: moduleLink('rejected-wholesalers-info') },
            ] },
            { id: 'rejected-stores', label: 'Store', children: [
              { id: 'rejected-stores-info', label: 'Customer Information', to: moduleLink('rejected-stores-info') },
            ] },
          ] },
        ],
      },
    ],
  },
  {
    id: 'hr', label: 'HR', icon: 'users-round', to: '/admin/hr', children: [
      {
        id: 'personnel-management', label: 'Personnel Management', children: [
          { id: 'administrative-rank', label: 'Administrative Rank', to: moduleLink('administrative-rank') },
          { id: 'personnel-file', label: 'Personnel File', to: '/staffs?tab=team' },
          { id: 'employment-contract', label: 'Employment Contract', to: moduleLink('employment-contract') },
        ],
      },
      {
        id: 'work-management', label: 'Work Management', children: [
          { id: 'attendance', label: 'Attendance', children: [
            { id: 'attendance-registration', label: 'Attendance Registration Form', to: '/staffs?tab=attendance' },
          ] },
          { id: 'performance', label: 'Performance', children: [
            { id: 'monthly-performance-evaluation', label: 'Monthly Performance Evaluation Form', to: moduleLink('monthly-performance-evaluation') },
          ] },
          { id: 'rewards-punishments', label: 'Rewards and Punishments', children: [
            { id: 'rewards-punishments-retention', label: 'Reward and Punishment Record Retention', to: moduleLink('rewards-punishments-retention') },
          ] },
        ],
      },
    ],
  },
  {
    id: 'settings', label: 'Settings', icon: 'settings', children: [
      { id: 'role-management', label: 'Role Management', icon: 'key', to: '/admin/roles' },
      { id: 'permission-start-stop', label: 'Permission / Start-Stop Settings', to: moduleLink('permission-start-stop') },
    ],
  },
];

export type AdminModuleInfo = { title: string; department: string; status: 'planned'; note: string };
export const adminModuleInfo: Record<string, AdminModuleInfo> = {
  'permission-start-stop': { title: 'Permission / Start-Stop Settings', department: 'Settings', status: 'planned', note: 'The current source has administrator and role checks, but does not yet contain the complete department permission and start/stop control screen described in the framework.' },
  'raw-material-outbound': { title: 'Raw Material Warehouse Outbound', department: 'Production', status: 'planned', note: 'The current production workflow records receipts and batch consumption. A dedicated warehouse outbound application and review register is not present in this project version.' },
  'outer-packaging-outbound': { title: 'Outer Packaging Warehouse Outbound', department: 'Production', status: 'planned', note: 'Packaging is represented as a production material category, but a separate packaging outbound register is not present in this project version.' },
  'maintenance-renovation-completed': { title: 'Maintenance / Renovation – Completed', department: 'Production', status: 'planned', note: 'The supplied framework calls for equipment maintenance and renovation applications with completed and unfinished registers. A corresponding equipment module was not found in the current source.' },
  'maintenance-renovation-unfinished': { title: 'Maintenance / Renovation – Unfinished', department: 'Production', status: 'planned', note: 'The supplied framework calls for equipment maintenance and renovation applications with completed and unfinished registers. A corresponding equipment module was not found in the current source.' },
  'periodic-maintenance-completed': { title: 'Periodic Maintenance – Completed', department: 'Production', status: 'planned', note: 'A periodic equipment maintenance registration workflow is not present in the current source.' },
  'periodic-maintenance-unfinished': { title: 'Periodic Maintenance – Unfinished', department: 'Production', status: 'planned', note: 'A periodic equipment maintenance registration workflow is not present in the current source.' },
  'new-equipment-approval': { title: 'New Equipment Procurement Approval', department: 'Production', status: 'planned', note: 'A dedicated new-equipment procurement request and central approval workflow is not present in the current source.' },
  'new-equipment-completed': { title: 'New Equipment Procurement Completed', department: 'Production', status: 'planned', note: 'A dedicated completed equipment procurement register is not present in the current source.' },
  'full-time-application-approval': { title: 'Full-Time Sales Application / Approval', department: 'Sales', status: 'planned', note: 'The staff directory supports full-time and part-time salesperson classifications. A separate applicant submission and approval register is not present; the connected workspace shows the current classified team and links to the existing HR, user, itinerary and report workflows.' },
  'full-time-trip-tracking': { title: 'Full-Time Sales Trip Tracking', department: 'Sales', status: 'planned', note: 'Uses the shared itinerary and visit workflow, filtered to salespeople classified as full-time. Planned stops are linked to actual field visits when salesperson, customer and work date match.' },
  'full-time-work-report': { title: 'Full-Time Sales Work Report', department: 'Sales', status: 'planned', note: 'The current application has shared work-report records, but the existing data model does not reliably distinguish full-time from part-time salespeople. This framework entry remains separate until the classification is confirmed.' },
  'part-time-application-approval': { title: 'Part-Time Sales Application / Approval', department: 'Sales', status: 'planned', note: 'The current application supports salesperson accounts and field workflows, but it does not distinguish full-time salesperson applications from part-time applications as shown in the framework.' },
  'part-time-trip-tracking': { title: 'Part-Time Sales Trip Tracking', department: 'Sales', status: 'planned', note: 'Uses the shared itinerary and visit workflow, filtered to salespeople classified as part-time. Planned stops are linked to actual field visits when salesperson, customer and work date match.' },
  'part-time-work-report': { title: 'Part-Time Sales Work Report', department: 'Sales', status: 'planned', note: 'The current application has shared work-report records, but the existing data model does not reliably distinguish full-time from part-time salespeople. This framework entry remains separate until the classification is confirmed.' },
  'cooperating-agents-info': { title: 'Cooperating Agents – Customer Information', department: 'Sales', status: 'planned', note: 'A shared customer register exists. The current customer_segment values are retail, distributor, key_account and institutional; the source does not establish a safe mapping from those values to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'cooperating-agents-contracts': { title: 'Cooperating Agents – Contract Files', department: 'Sales', status: 'planned', note: 'Customer records exist, but a dedicated agent contract-file register was not confirmed in the current customer workflow.' },
  'cooperating-wholesalers-info': { title: 'Cooperating Wholesalers – Customer Information', department: 'Sales', status: 'planned', note: 'A shared customer register exists. The current customer_segment values are retail, distributor, key_account and institutional; the source does not establish a safe mapping from those values to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'cooperating-wholesalers-contracts': { title: 'Cooperating Wholesalers – Contract Files', department: 'Sales', status: 'planned', note: 'Customer records exist, but a dedicated wholesaler contract-file register was not confirmed in the current customer workflow.' },
  'cooperating-stores-info': { title: 'Cooperating Stores – Customer Information', department: 'Sales', status: 'planned', note: 'A shared customer register exists. The current customer_segment values are retail, distributor, key_account and institutional; the source does not establish a safe mapping from those values to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'cooperating-stores-contracts': { title: 'Cooperating Stores – Contract Files', department: 'Sales', status: 'planned', note: 'Customer records exist, but a dedicated store contract-file register was not confirmed in the current customer workflow.' },
  'potential-agents-info': { title: 'Potential Agents – Customer Information', department: 'Sales', status: 'planned', note: 'A shared prospective-customer register exists. The current customer_segment values do not establish a safe mapping to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'potential-wholesalers-info': { title: 'Potential Wholesalers – Customer Information', department: 'Sales', status: 'planned', note: 'A shared prospective-customer register exists. The current customer_segment values do not establish a safe mapping to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'potential-stores-info': { title: 'Potential Stores – Customer Information', department: 'Sales', status: 'planned', note: 'A shared prospective-customer register exists. The current customer_segment values do not establish a safe mapping to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'rejected-agents-info': { title: 'Rejected Agents – Customer Information', department: 'Sales', status: 'planned', note: 'A shared rejected-customer register exists. The current customer_segment values do not establish a safe mapping to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'rejected-wholesalers-info': { title: 'Rejected Wholesalers – Customer Information', department: 'Sales', status: 'planned', note: 'A shared rejected-customer register exists. The current customer_segment values do not establish a safe mapping to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'rejected-stores-info': { title: 'Rejected Stores – Customer Information', department: 'Sales', status: 'planned', note: 'A shared rejected-customer register exists. The current customer_segment values do not establish a safe mapping to Agent, Wholesaler and Store. Category-specific filtering must wait for an agreed business mapping.' },
  'administrative-rank': { title: 'Administrative Rank', department: 'HR', status: 'planned', note: 'Staff records and assigned roles exist, but a separate HR administrative-rank configuration workflow was not confirmed.' },
  'employment-contract': { title: 'Employment Contract', department: 'HR', status: 'planned', note: 'The current staff workspace provides personnel records. A dedicated employee employment-contract register was not confirmed.' },
  'monthly-performance-evaluation': { title: 'Monthly Performance Evaluation Form', department: 'HR', status: 'planned', note: 'The current system has sales and commission performance reporting. A separate monthly HR performance evaluation form is not present.' },
  'rewards-punishments-retention': { title: 'Reward and Punishment Record Retention', department: 'HR', status: 'planned', note: 'A dedicated rewards and disciplinary record register is not present in the current source.' },
};
