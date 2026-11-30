import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { HistoryTimeline, StatusBadge } from './AdmissionsShared.jsx';
import {
  ADMISSION_CATEGORIES,
  DOCUMENT_SLOTS,
  EDITABLE_FIELDS,
  getRequiredDocumentTypes,
  isEditableStatus,
  toDraftPatchPayload,
  validateDocumentSelection,
  validateSubmissionForm,
} from './admissionsConstants.js';
import { triggerBlobDownload, useAdmissionsApi } from './useAdmissionsApi.js';

function initialForm(app) {
  const form = {};
  for (const field of EDITABLE_FIELDS) {
    form[field] = app?.[field] ?? '';
  }
  return form;
}

export function StudentApplicationPage() {
  const { id } = useParams();
  const api = useAdmissionsApi();
  const [application, setApplication] = useState(null);
  const [form, setForm] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [documents, setDocuments] = useState([]);
  const [history, setHistory] = useState([]);
  const [courses, setCourses] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({});
  const [withdrawReason, setWithdrawReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async (signal) => {
    const [appRes, docsRes, historyRes, catalog] = await Promise.all([
      api.getApplication(id, signal),
      api.listDocuments(id, signal),
      api.getHistory(id, signal),
      api.getCatalog(signal),
    ]);
    if (signal?.aborted) return;
    setApplication(appRes.application);
    setForm(initialForm(appRes.application));
    setDocuments(docsRes);
    setHistory(historyRes);
    setCourses(catalog.courses);
    setAcademicYears(catalog.academicYears);
  }, [api, id]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    loadAll(controller.signal)
      .catch((err) => {
        if (err.code !== 'CANCELLED') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [loadAll]);

  const editable = application ? isEditableStatus(application.status) : false;
  const docByType = useMemo(() => new Map(documents.map((d) => [d.docType, d])), [documents]);
  const requiredTypes = useMemo(() => new Set(getRequiredDocumentTypes(form.category)), [form.category]);
  const course = courses.find((c) => c.id === application?.courseId);
  const year = academicYears.find((y) => y.id === application?.academicYearId);

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
  }

  async function handleSaveDraft(event) {
    event?.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await api.updateApplication(id, toDraftPatchPayload(form));
      setApplication(updated);
      setForm(initialForm(updated));
      setNotice('Draft saved.');
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit() {
    setError('');
    setNotice('');
    const errors = validateSubmissionForm(form);
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      setError('Complete all required application fields before submitting.');
      return;
    }
    setBusy(true);
    try {
      await api.updateApplication(id, toDraftPatchPayload(form));
      await api.submitApplication(id);
      await loadAll();
      setNotice('Application submitted for review.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await api.withdrawApplication(id, withdrawReason.trim() || undefined);
      await loadAll();
      setNotice('Application withdrawn.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(docType, file) {
    setError('');
    setNotice('');
    const fileError = validateDocumentSelection(file);
    if (fileError) {
      setError(fileError);
      return;
    }
    setUploadProgress((prev) => ({ ...prev, [docType]: 1 }));
    try {
      await api.uploadDocument(id, docType, file, (evt) => {
        if (!evt.total) return;
        setUploadProgress((prev) => ({ ...prev, [docType]: Math.round((evt.loaded / evt.total) * 100) }));
      });
      await loadAll();
      setNotice(`${docType} uploaded.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadProgress((prev) => ({ ...prev, [docType]: 0 }));
    }
  }

  async function handleDeleteDoc(doc) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await api.deleteDocument(id, doc.id);
      await loadAll();
      setNotice(`${doc.docType} removed.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadDoc(doc) {
    setError('');
    try {
      const res = await api.downloadDocument(id, doc.id);
      triggerBlobDownload(res.data, doc.originalName);
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <LoadingState />;
  if (!application) {
    return (
      <div className="erp-card">
        <p className="erp-alert erp-alert-error" role="alert">{error || 'Application not found.'}</p>
        <Link to="/admissions">Back to applications</Link>
      </div>
    );
  }

  return (
    <div>
      <div className="erp-page-header">
        <div>
          <h1>Application #{application.id}</h1>
          <p className="erp-subtitle">
            {course ? `${course.code} — ${course.name}` : `Course #${application.courseId}`} ·{' '}
            {year ? year.label : `Year #${application.academicYearId}`}
          </p>
        </div>
        <div className="erp-actions" style={{ marginTop: 0 }}>
          <StatusBadge status={application.status} />
          <Link to="/admissions" className="erp-btn erp-btn-secondary">Back</Link>
        </div>
      </div>

      {error && <div className="erp-alert erp-alert-error" role="alert">{error}</div>}
      {notice && <div className="erp-alert erp-alert-success" role="status">{notice}</div>}

      {application.decisionReason && (
        <div className="erp-alert erp-alert-warning" role="status">
          <strong>Officer Feedback:</strong> {application.decisionReason}
        </div>
      )}

      {application.status === 'ENROLLED' && application.studentNo && (
        <div className="erp-alert erp-alert-success" role="status">
          <strong>Enrolled:</strong> Your official Student ID is <strong>{application.studentNo}</strong>.
        </div>
      )}

      <form onSubmit={handleSaveDraft}>
        <section className="erp-card">
          <h2>1. Personal & Category Details</h2>
          <div className="erp-grid">
            <div className="erp-field">
              <label htmlFor="fullName">Full Name</label>
              <input id="fullName" disabled={!editable} value={form.fullName} onChange={(e) => updateField('fullName', e.target.value)} />
              {fieldErrors.fullName && <small style={{ color: '#b91c1c' }}>{fieldErrors.fullName}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="dob">Date of Birth</label>
              <input id="dob" type="date" disabled={!editable} value={form.dob} onChange={(e) => updateField('dob', e.target.value)} />
              {fieldErrors.dob && <small style={{ color: '#b91c1c' }}>{fieldErrors.dob}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="gender">Gender</label>
              <input id="gender" disabled={!editable} value={form.gender} onChange={(e) => updateField('gender', e.target.value)} />
              {fieldErrors.gender && <small style={{ color: '#b91c1c' }}>{fieldErrors.gender}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="category">Category</label>
              <select id="category" disabled={!editable} value={form.category} onChange={(e) => updateField('category', e.target.value)}>
                <option value="">Select category...</option>
                {ADMISSION_CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
              </select>
              {fieldErrors.category && <small style={{ color: '#b91c1c' }}>{fieldErrors.category}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="phone">Phone</label>
              <input id="phone" disabled={!editable} value={form.phone} onChange={(e) => updateField('phone', e.target.value)} />
              {fieldErrors.phone && <small style={{ color: '#b91c1c' }}>{fieldErrors.phone}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" disabled={!editable} value={form.email} onChange={(e) => updateField('email', e.target.value)} />
              {fieldErrors.email && <small style={{ color: '#b91c1c' }}>{fieldErrors.email}</small>}
            </div>
          </div>
          <div className="erp-field" style={{ marginTop: '1rem' }}>
            <label htmlFor="address">Address</label>
            <textarea id="address" rows={2} disabled={!editable} value={form.address} onChange={(e) => updateField('address', e.target.value)} />
            {fieldErrors.address && <small style={{ color: '#b91c1c' }}>{fieldErrors.address}</small>}
          </div>
        </section>

        <section className="erp-card">
          <h2>2. Guardian Details</h2>
          <div className="erp-grid">
            <div className="erp-field">
              <label htmlFor="guardianName">Guardian Name</label>
              <input id="guardianName" disabled={!editable} value={form.guardianName} onChange={(e) => updateField('guardianName', e.target.value)} />
              {fieldErrors.guardianName && <small style={{ color: '#b91c1c' }}>{fieldErrors.guardianName}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="guardianPhone">Guardian Phone</label>
              <input id="guardianPhone" disabled={!editable} value={form.guardianPhone} onChange={(e) => updateField('guardianPhone', e.target.value)} />
              {fieldErrors.guardianPhone && <small style={{ color: '#b91c1c' }}>{fieldErrors.guardianPhone}</small>}
            </div>
          </div>
        </section>

        <section className="erp-card">
          <h2>3. Previous Academic Qualification</h2>
          <div className="erp-grid">
            <div className="erp-field">
              <label htmlFor="lastQualification">Last Qualification</label>
              <input id="lastQualification" disabled={!editable} value={form.lastQualification} onChange={(e) => updateField('lastQualification', e.target.value)} />
              {fieldErrors.lastQualification && <small style={{ color: '#b91c1c' }}>{fieldErrors.lastQualification}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="lastBoard">Board / University</label>
              <input id="lastBoard" disabled={!editable} value={form.lastBoard} onChange={(e) => updateField('lastBoard', e.target.value)} />
              {fieldErrors.lastBoard && <small style={{ color: '#b91c1c' }}>{fieldErrors.lastBoard}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="lastYear">Passing Year</label>
              <input id="lastYear" type="number" disabled={!editable} value={form.lastYear} onChange={(e) => updateField('lastYear', e.target.value)} />
              {fieldErrors.lastYear && <small style={{ color: '#b91c1c' }}>{fieldErrors.lastYear}</small>}
            </div>
            <div className="erp-field">
              <label htmlFor="lastPercentage">Percentage</label>
              <input id="lastPercentage" type="number" step="0.01" disabled={!editable} value={form.lastPercentage} onChange={(e) => updateField('lastPercentage', e.target.value)} />
              {fieldErrors.lastPercentage && <small style={{ color: '#b91c1c' }}>{fieldErrors.lastPercentage}</small>}
            </div>
          </div>
          {editable && (
            <div className="erp-actions">
              <button type="submit" className="erp-btn erp-btn-secondary" disabled={busy}>
                Save Draft
              </button>
              <button type="button" className="erp-btn erp-btn-primary" disabled={busy} onClick={handleSubmit}>
                {application.status === 'CHANGES_REQUESTED' ? 'Resubmit Application' : 'Submit Application'}
              </button>
            </div>
          )}
        </section>
      </form>

      <section className="erp-card">
        <h2>4. Required-Document Checklist (Max 2 MiB · PDF, JPEG, PNG)</h2>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Requirement</th>
                <th>Status</th>
                <th>File</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {DOCUMENT_SLOTS.map(({ docType, label, accept }) => {
                const doc = docByType.get(docType);
                const isRequired = requiredTypes.has(docType);
                const pct = uploadProgress[docType] || 0;
                return (
                  <tr key={docType}>
                    <td><strong>{label}</strong><br /><small>{docType}</small></td>
                    <td>{isRequired ? 'Required' : 'Optional'}</td>
                    <td>
                      {doc ? <StatusBadge status={doc.verificationStatus} /> : <span className="erp-badge tone-neutral">MISSING</span>}
                      {doc?.remark && <div style={{ color: '#991b1b', marginTop: 4 }}><small>{doc.remark}</small></div>}
                    </td>
                    <td>
                      {doc ? `${doc.originalName} (${Math.ceil(doc.sizeBytes / 1024)} KiB)` : '—'}
                      {pct > 0 && <div className="erp-progress"><div style={{ width: `${pct}%` }} /></div>}
                    </td>
                    <td>
                      <div className="erp-actions" style={{ marginTop: 0 }}>
                        {doc && (
                          <button type="button" className="erp-btn erp-btn-secondary" onClick={() => handleDownloadDoc(doc)}>
                            Download
                          </button>
                        )}
                        {editable && (
                          <label className="erp-btn erp-btn-primary" style={{ cursor: 'pointer' }}>
                            {doc ? 'Replace' : 'Upload'}
                            <input
                              type="file"
                              accept={accept}
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) handleUpload(docType, file);
                              }}
                            />
                          </label>
                        )}
                        {editable && doc && (
                          <button type="button" className="erp-btn erp-btn-danger" disabled={busy} onClick={() => handleDeleteDoc(doc)}>
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {editable && (
        <section className="erp-card">
          <h2>Withdraw Application</h2>
          <div className="erp-field">
            <label htmlFor="withdraw-reason">Optional Reason</label>
            <input id="withdraw-reason" value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} />
          </div>
          <div className="erp-actions">
            <button type="button" className="erp-btn erp-btn-danger" disabled={busy} onClick={handleWithdraw}>
              Withdraw Application
            </button>
          </div>
        </section>
      )}

      <section className="erp-card">
        <h2>Status History</h2>
        <HistoryTimeline history={history} />
      </section>
    </div>
  );
}
