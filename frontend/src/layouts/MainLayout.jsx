import { Link, Outlet } from 'react-router-dom';

export function MainLayout() {
  return (
    <div>
      <header>
        <strong>CampusSync ERP</strong>
      </header>
      <div style={{ display: 'flex' }}>
        <aside style={{ width: 220 }}>
          <nav aria-label="Main navigation">
            <Link to="/portal/exams">Examination &amp; Results</Link>
          </nav>
        </aside>
        <main style={{ flex: 1, padding: 16 }}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
