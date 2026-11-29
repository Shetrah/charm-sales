import { NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3, Boxes, ChevronDown, Factory, Gauge, History, KeyRound, Package, PackageCheck,
  Settings, ShieldCheck, Users, UsersRound, Wallet, Warehouse, Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { adminFramework, type AdminFrameworkNode } from './adminFramework';

const icons: Record<string, LucideIcon> = {
  settings: Settings,
  factory: Factory,
  warehouse: Warehouse,
  package: Package,
  boxes: Boxes,
  wrench: Wrench,
  'package-check': PackageCheck,
  wallet: Wallet,
  users: Users,
  'users-round': UsersRound,
};

function hasCurrentRoute(node: AdminFrameworkNode, pathname: string): boolean {
  if (node.to) {
    const target = node.to.split('?')[0];
    if (pathname === target || (target !== '/admin' && target !== '/' && pathname.startsWith(`${target}/`))) return true;
  }
  return (node.children ?? []).some(child => hasCurrentRoute(child, pathname));
}

function TreeNode({ node, depth = 0, pathname }: { node: AdminFrameworkNode; depth?: number; pathname: string }) {
  if (node.children?.length) {
    const Icon = node.icon ? icons[node.icon] : undefined;
    return (
      <details className={`admin-tree-branch admin-tree-depth-${Math.min(depth, 4)}`} open={hasCurrentRoute(node, pathname)}>
        <summary>
          <ChevronDown className="admin-tree-chevron" size={14} />
          {Icon && <Icon className="admin-tree-icon" size={16} />}
          <span>{node.label}</span>
        </summary>
        <div className="admin-tree-children">
          {node.children.map(child => <TreeNode key={child.id} node={child} depth={depth + 1} pathname={pathname} />)}
        </div>
      </details>
    );
  }
  return (
    <NavLink className="admin-tree-link" to={node.to ?? `/admin/modules/${node.id}`}>
      <span className="admin-tree-link-marker" />
      <span>{node.label}</span>
    </NavLink>
  );
}

export default function AdminNavigation() {
  const location = useLocation();
  return (
    <div className="admin-navigation">
      <div className="admin-navigation-caption">ADMINISTRATOR FRAMEWORK</div>
      <NavLink to="/admin" end className="admin-home-link">
        <Gauge size={17} />
        <span>Executive Dashboard</span>
      </NavLink>
      <div className="admin-navigation-caption admin-navigation-framework-caption">COMPANY STRUCTURE</div>
      {adminFramework.map(section => {
        const Icon = section.icon ? icons[section.icon] : undefined;
        return (
          <details key={section.id} className="admin-root-section" open={hasCurrentRoute(section, location.pathname)}>
            <summary>
              <ChevronDown className="admin-tree-chevron" size={14} />
              {Icon && <Icon size={17} className="admin-root-icon" />}
              <span>{section.label}</span>
            </summary>
            <div className="admin-root-children">
              {(section.children ?? []).map(node => <TreeNode key={node.id} node={node} depth={0} pathname={location.pathname} />)}
            </div>
          </details>
        );
      })}
      <div className="admin-navigation-caption admin-navigation-framework-caption" style={{marginTop:'10px'}}>MANAGEMENT</div>
      <NavLink to="/admin/approvals" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <ShieldCheck size={16}/><span>Approval Centre</span>
      </NavLink>
      <NavLink to="/admin/reports" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <BarChart3 size={16}/><span>Executive Reports</span>
      </NavLink>
      <NavLink to="/admin/audit" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <History size={16}/><span>Audit Activity</span>
      </NavLink>
      <NavLink to="/admin/users" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <Users size={16}/><span>User Management</span>
      </NavLink>
      <NavLink to="/admin/roles" end className={({isActive})=>`admin-mgmt-link${isActive?' active':''}`}>
        <KeyRound size={16}/><span>Role Management</span>
      </NavLink>
      <div className="admin-navigation-footnote">
        <ShieldCheck size={14} />
        <span>Central oversight · Department-owned records</span>
      </div>
    </div>
  );
}
