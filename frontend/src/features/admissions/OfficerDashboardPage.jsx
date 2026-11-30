import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { useSessionProfile } from '../auth/SessionProfile.jsx';
import { StatusBadge } from './AdmissionsShared.jsx';
import { ADMISSION_STATUSES } from './admissionsConstants.js';
import { useAdmissionsApi } from './useAdmissionsApi.js';

export function OfficerDashboardPage() {
  const api = useAdmissionsApi();
  const { profile } = useSessionProfile();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [status, setStatus] = useState('');
  const [courseId, setCourseId] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [courses, setCourses] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api.getCatalog(controller.signal)
      .then((catalog) => {
        if (controller.signal.aborted) return;
        setCourses(catalog.courses);
        setAcademicYears(catalog.academicYears);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [api]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = { page, limit };
    if (status) params.status = status;
    if (courseId) params.courseId = Number(courseId);
    if (academicYearId) params.academicYearId = Number(academicYearId);

    api.listReviewQueue(params, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(res.items ?? []);
        setTotal(res.total ?? 0);
      })
      .catch((err) => {
        if (err.code !== 'CANCELLED') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, page, limit, status, courseId, academicYearId]);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const yearMap = useMemo(() => new Map(academicYears.map((y) => [y.id, y])), [academicYears]);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div>
      <div className="erp-page-header">
        <div>
          <h1>Admissions Review Queue</h1>
          <p className="erp-subtitle">Review submitted applications, verify documents, and record decisions.</p>
        </div>
      </div>

      {profile.role === 'ADMIN' && (
        <div className="erp-alert erp-alert-warning" role="status">
          Read-only ADMIN view: review mutations are restricted to ADMISSION_OFFICER accounts.
        </div>
      )}

      {error && <div className="erp-alert erp-alert-error" role="alert">{error}</div>}

      <section className="erp-card">
        <div className="erp-grid">
          <div className="erp-field">
            <label htmlFor="filter-status">Status</label>
            <select id="filter-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {ADMISSION_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </div>
          <div className="erp-field">
            <label htmlFor="filter-course">Course</label>
            <select id="filter-course" value={courseId} onChange={(e) => { setCourseId(e.target.value); setPage(1); }}>
              <option value="">All courses</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
            </select>
          </div>
          <div className="erp-field">
            <label htmlFor="filter-year">Academic Year</label>
            <select id="filter-year" value={academicYearId} onChange={(e) => { setAcademicYearId(e.target.value); setPage(1); }}>
              <option value="">All years</option>
              {academicYears.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
            </select>
          </div>
        </div>
      </section>

      <section className="erp-card">
        {loading ? (
          <LoadingState />
        ) : !items.length ? (
          <p className="erp-subtitle">No applications match the selected filters.</p>
        ) : (
          <>
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Applicant</th>
                    <th>Course</th>
                    <th>Academic Year</th>
                    <th>Status</th>
                    <th>Submitted</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const course = courseMap.get(item.courseId);
                    const year = yearMap.get(item.academicYearId);
                    return (
                      <tr key={item.id}>
                        <td>#{item.id}</td>
                        <td>{item.fullName || '—'}</td>
                        <td>{course ? `${course.code} — ${course.name}` : `Course #${item.courseId}`}</td>
                        <td>{year ? year.label : `Year #${item.academicYearId}`}</td>
                        <td><StatusBadge status={item.status} /></td>
                        <td>{item.submittedAt ? new Date(item.submittedAt).toLocaleString() : '—'}</td>
                        <td><Link to={`/admissions/officer/${item.id}`}>Review</Link></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="erp-actions" style={{ justifyContent: 'space-between' }}>
              <span className="erp-subtitle">Page {page} of {totalPages} ({total} total)</span>
              <div className="erp-actions" style={{ marginTop: 0 }}>
                <button type="button" className="erp-btn erp-btn-secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </button>
                <button type="button" className="erp-btn erp-btn-secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
