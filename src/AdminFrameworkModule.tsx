import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ClipboardList, Construction, ShieldCheck } from 'lucide-react';
import { adminModuleInfo } from './adminFramework';

export default function AdminFrameworkModule() {
  const { moduleId = '' } = useParams();
  const info = adminModuleInfo[moduleId];

  if (!info) {
    return (
      <main className="content admin-module-page">
        <div className="page-heading"><div><span className="eyebrow">ADMINISTRATOR FRAMEWORK</span><h1>Framework module</h1><p>This module reference was not found in the administrator framework registry.</p></div></div>
        <Link className="admin-back-link" to="/admin"><ArrowLeft size={16} /> Back to Executive Dashboard</Link>
      </main>
    );
  }

  return (
    <main className="content admin-module-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{info.department.toUpperCase()} · ADMINISTRATOR FRAMEWORK</span>
          <h1>{info.title}</h1>
          <p>This entry is retained in the exact hierarchy of the supplied company management framework.</p>
        </div>
        <Link className="admin-back-link" to="/admin"><ArrowLeft size={16} /> Executive Dashboard</Link>
      </div>
      <section className="card admin-module-status-card">
        <div className="admin-module-status-icon"><Construction size={24} /></div>
        <div className="admin-module-status-copy">
          <span className="admin-module-status-label">Framework requirement · Implementation pending</span>
          <h2>{info.title}</h2>
          <p>{info.note}</p>
          <div className="admin-module-preservation-note"><ShieldCheck size={16} /> No existing business records or workflows were changed to create this framework entry.</div>
        </div>
      </section>
      <section className="card admin-module-next-card">
        <ClipboardList size={20} />
        <div><strong>Implementation note</strong><p>This module should be designed against the existing database and departmental workflow before data tables, approvals or write actions are added.</p></div>
      </section>
    </main>
  );
}
