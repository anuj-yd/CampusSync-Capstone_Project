import { NavLink, Outlet } from 'react-router-dom';

export function MainLayout() {
  return (
    <div className="erp-shell">
      <header className="erp-header">
        <span className="erp-brand">CampusSync ERP</span>
        <div className="erp-header-meta">
          <span>Admissions &amp; Core</span>
        </div>
      </header>
      <div className="erp-body">
        <aside className="erp-sidebar">
          <nav className="erp-nav" aria-label="Primary Navigation">
            <NavLink to="/portal">Portal</NavLink>
            <NavLink to="/admissions" end>Student Admissions</NavLink>
            <NavLink to="/admissions/officer">Officer Review</NavLink>
          </nav>
        </aside>
        <main className="erp-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
