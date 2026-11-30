import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { StatusBadge } from './AdmissionsShared.jsx';
import { useAdmissionsApi } from './useAdmissionsApi.js';

export function StudentAdmissionsDashboard() {
  const api = useAdmissionsApi();
  const navigate = useNavigate();
  const [applications, setApplications] = useState([]);
  const [courses, setCourses] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [courseId, setCourseId] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.listMyApplications({ page: 1, limit: 20 }, controller.signal),
      api.getCatalog(controller.signal),
    ])
      .then(([appsRes, catalog]) => {
        if (controller.signal.aborted) return;
        setApplications(appsRes.items ?? []);
        setCourses(catalog.courses);
        setAcademicYears(catalog.academicYears);
        if (catalog.courses[0]) setCourseId(String(catalog.courses[0].id));
        const openYear = catalog.academicYears.find((y) => y.openForAdmissions) ?? catalog.academicYears[0];
        if (openYear) setAcademicYearId(String(openYear.id));
      })
      .catch((err) => {
        if (err.code !== 'CANCELLED') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api]);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const yearMap = useMemo(() => new Map(academicYears.map((y) => [y.id, y])), [academicYears]);

  async function handleCreate(event) {
    event.preventDefault();
    setError('');
    if (!courseId || !academicYearId) {
      setError('Select both a course and an academic year.');
      return;
    }
    setCreating(true);
    try {
      const created = await api.createApplication({
        courseId: Number(courseId),
        academicYearId: Number(academicYearId),
      });
      navigate(`/admissions/${created.id}`);
    } catch (err) {
      setError(err.message);
      setCreating(false);
    }
  }

  if (loading) return <LoadingState />;

  return (
    <div>
      <div className="erp-page-header">
        <div>
          <h1>Student Admissions</h1>
          <p className="erp-subtitle">Create a new application or continue an existing submission.</p>
        </div>
      </div>

      {error && <div className="erp-alert erp-alert-error" role="alert">{error}</div>}

      <section className="erp-card">
        <h2>Start New Application</h2>
        <form onSubmit={handleCreate}>
          <div className="erp-grid">
            <div className="erp-field">
              <label htmlFor="new-course">Course</label>
              <select
                id="new-course"
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                required
              >
                <option value="">Select course...</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} — {course.name} ({course.durationYears} yrs)
                  </option>
                ))}
              </select>
            </div>
            <div className="erp-field">
              <label htmlFor="new-year">Academic Year</label>
              <select
                id="new-year"
                value={academicYearId}
                onChange={(e) => setAcademicYearId(e.target.value)}
                required
              >
                <option value="">Select academic year...</option>
                {academicYears.map((year) => (
                  <option key={year.id} value={year.id}>
                    {year.label}{year.openForAdmissions ? ' (Open)' : ' (Closed for Admissions)'}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="erp-actions">
            <button type="submit" className="erp-btn erp-btn-primary" disabled={creating || !courses.length || !academicYears.length}>
              {creating ? 'Creating...' : 'Create Application Draft'}
            </button>
          </div>
        </form>
      </section>

      <section className="erp-card">
        <h2>My Applications</h2>
        {!applications.length ? (
          <p className="erp-subtitle">You have not created any admission applications yet.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Application</th>
                  <th>Course</th>
                  <th>Academic Year</th>
                  <th>Status</th>
                  <th>Student ID</th>
                  <th>Updated</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((app) => {
                  const course = courseMap.get(app.courseId);
                  const year = yearMap.get(app.academicYearId);
                  return (
                    <tr key={app.id}>
                      <td>#{app.id}</td>
                      <td>{course ? `${course.code} — ${course.name}` : `Course #${app.courseId}`}</td>
                      <td>{year ? year.label : `Year #${app.academicYearId}`}</td>
                      <td><StatusBadge status={app.status} /></td>
                      <td>{app.status === 'ENROLLED' && app.studentNo ? <strong>{app.studentNo}</strong> : '—'}</td>
                      <td>{new Date(app.updatedAt).toLocaleString()}</td>
                      <td><Link to={`/admissions/${app.id}`}>Open</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
