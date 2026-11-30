import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { useSessionProfile } from '../auth/SessionProfile.jsx';
import { HistoryTimeline, StatusBadge } from './AdmissionsShared.jsx';
import { buildOfficerActions } from './admissionsConstants.js';
import { triggerBlobDownload, useAdmissionsApi } from './useAdmissionsApi.js';

export function OfficerReviewPage() {
  const { id } = useParams();
  const api = useAdmissionsApi();
  const { profile } = useSessionProfile();
  const [application, setApplication] = useState(null);
  const [etag, setEtag] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [history, setHistory] = useState([]);
  const [reason, setReason] = useState('');
  const [docReasons, setDocReasons] = useState({});
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewType, setPreviewType] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmEnrol, setConfirmEnrol] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const isOfficer = profile.role === 'ADMISSION_OFFICER';

  const loadAll = useCallback(async (signal) => {
    const [appRes, docsRes, historyRes] = await Promise.all([
      api.getApplication(id, signal),
      api.listDocuments(id, signal),
      api.getHistory(id, signal),
    ]);
    if (signal?.aborted) return;
    setApplication(appRes.application);
    setEtag(appRes.etag);
    setDocuments(docsRes);
    setHistory(historyRes);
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

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  async function runMutation(action, successMessage) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action();
      await loadAll();
      setReason('');
      setNotice(successMessage);
    } catch (err) {
      if (err.status === 412) {
        await loadAll().catch(() => {});
        setError('Stale review version (HTTP 412). Application and document state refreshed.');
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDownload(doc, preview = false) {
    setError('');
    try {
      const res = await api.downloadDocument(id, doc.id);
      if (preview) {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(URL.createObjectURL(res.data));
        setPreviewType(doc.mimeType);
      } else {
        triggerBlobDownload(res.data, doc.originalName);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <LoadingState />;
  if (!application) {
    return (
      <div className="erp-card">
        <p className="erp-alert erp-alert-error" role="alert">{error || 'Application not found.'}</p>
        <Link to="/admissions/officer">Back to queue</Link>
      </div>
    );
  }

  const availableActions = isOfficer ? buildOfficerActions(application.status) : [];

  return (
    <div>
      <div className="erp-page-header">
        <div>
          <h1>Review Application #{application.id}</h1>
          <p className="erp-subtitle">{application.fullName || 'Unnamed Applicant'} · Category: {application.category || '—'}</p>
        </div>
        <div className="erp-actions" style={{ marginTop: 0 }}>
          <StatusBadge status={application.status} />
          <Link to="/admissions/officer" className="erp-btn erp-btn-secondary">Back to Queue</Link>
        </div>
      </div>

      {!isOfficer && (
        <div className="erp-alert erp-alert-warning" role="status">
          Read-only access: only ADMISSION_OFFICER accounts may verify documents or record review decisions.
        </div>
      )}

      {error && <div className="erp-alert erp-alert-error" role="alert">{error}</div>}
      {notice && <div className="erp-alert erp-alert-success" role="status">{notice}</div>}

      {application.status === 'ENROLLED' && (
        <section className="erp-card" aria-label="Enrolment Summary">
          <h2>Enrolment Completed</h2>
          <p style={{ marginBottom: 0 }}>
            <strong>Enrolment Status:</strong> ENROLLED ·{' '}
            <strong>Student ID:</strong> {application.studentNo || 'Pending'}
          </p>
        </section>
      )}

      <section className="erp-card">
        <h2>Applicant Snapshot</h2>
        <div className="erp-grid">
          <div><strong>Full Name:</strong> {application.fullName || '—'}</div>
          <div><strong>DOB:</strong> {application.dob || '—'}</div>
          <div><strong>Gender:</strong> {application.gender || '—'}</div>
          <div><strong>Category:</strong> {application.category || '—'}</div>
          <div><strong>Phone:</strong> {application.phone || '—'}</div>
          <div><strong>Email:</strong> {application.email || '—'}</div>
          <div><strong>Guardian:</strong> {application.guardianName || '—'} ({application.guardianPhone || '—'})</div>
          <div><strong>Qualification:</strong> {application.lastQualification || '—'} · {application.lastBoard || '—'} ({application.lastYear || '—'}, {application.lastPercentage ?? '—'}%)</div>
        </div>
        <p style={{ marginBottom: 0 }}><strong>Address:</strong> {application.address || '—'}</p>
      </section>

      <section className="erp-card">
        <h2>Documents</h2>
        {!documents.length ? (
          <p className="erp-subtitle">No documents uploaded.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>File</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((doc) => (
                  <tr key={doc.id}>
                    <td><strong>{doc.docType}</strong></td>
                    <td>{doc.originalName} ({Math.ceil(doc.sizeBytes / 1024)} KiB)</td>
                    <td>
                      <StatusBadge status={doc.verificationStatus} />
                      {doc.remark && <div><small>{doc.remark}</small></div>}
                    </td>
                    <td>
                      <div className="erp-actions" style={{ marginTop: 0 }}>
                        <button type="button" className="erp-btn erp-btn-secondary" onClick={() => handleDownload(doc, true)}>
                          Preview
                        </button>
                        <button type="button" className="erp-btn erp-btn-secondary" onClick={() => handleDownload(doc, false)}>
                          Download
                        </button>
                        {isOfficer && application.status === 'UNDER_REVIEW' && (
                          <>
                            <button
                              type="button"
                              className="erp-btn erp-btn-success"
                              disabled={busy || doc.verificationStatus === 'VERIFIED'}
                              onClick={() => runMutation(
                                () => api.verifyDocument(id, doc.id, { status: 'VERIFIED' }, doc.reviewVersion),
                                `${doc.docType} verified.`,
                              )}
                            >
                              Verify
                            </button>
                            <input
                              aria-label={`Rejection reason for ${doc.docType}`}
                              placeholder="Rejection reason"
                              value={docReasons[doc.id] ?? ''}
                              onChange={(e) => setDocReasons((prev) => ({ ...prev, [doc.id]: e.target.value }))}
                              style={{ padding: '0.35rem 0.5rem', border: '1px solid #cbd5e1', borderRadius: '0.35rem' }}
                            />
                            <button
                              type="button"
                              className="erp-btn erp-btn-danger"
                              disabled={busy || doc.verificationStatus === 'REJECTED' || !(docReasons[doc.id] ?? '').trim()}
                              onClick={() => runMutation(
                                () => api.verifyDocument(id, doc.id, { status: 'REJECTED', reason: docReasons[doc.id].trim() }, doc.reviewVersion),
                                `${doc.docType} rejected.`,
                              )}
                            >
                              Reject Doc
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {previewUrl && (
          <div style={{ marginTop: '1rem' }}>
            <div className="erp-actions" style={{ justifyContent: 'space-between', marginTop: 0, marginBottom: '0.5rem' }}>
              <strong>Document Preview</strong>
              <button type="button" className="erp-btn erp-btn-secondary" onClick={() => { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }}>
                Close Preview
              </button>
            </div>
            {previewType === 'application/pdf' ? (
              <iframe title="Document Preview" src={previewUrl} style={{ width: '100%', height: 480, border: '1px solid #cbd5e1' }} />
            ) : (
              <img src={previewUrl} alt="Document preview" style={{ maxWidth: '100%', maxHeight: 480, border: '1px solid #cbd5e1' }} />
            )}
          </div>
        )}
      </section>

      {isOfficer && availableActions.length > 0 && (
        <section className="erp-card">
          <h2>Officer Decision</h2>
          {availableActions.includes('requestChanges') && (
            <div className="erp-field">
              <label htmlFor="decision-reason">Decision Reason (required for Request Changes or Reject)</label>
              <textarea id="decision-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          )}
          <div className="erp-actions">
            {availableActions.includes('startReview') && (
              <button
                type="button"
                className="erp-btn erp-btn-primary"
                disabled={busy}
                onClick={() => runMutation(() => api.startReview(id, etag), 'Review started.')}
              >
                Start Review
              </button>
            )}
            {availableActions.includes('requestChanges') && (
              <button
                type="button"
                className="erp-btn erp-btn-secondary"
                disabled={busy || !reason.trim()}
                onClick={() => runMutation(() => api.requestChanges(id, reason.trim(), etag), 'Changes requested.')}
              >
                Request Changes
              </button>
            )}
            {availableActions.includes('approve') && (
              <button
                type="button"
                className="erp-btn erp-btn-success"
                disabled={busy}
                onClick={() => runMutation(() => api.approveApplication(id, etag), 'Application approved.')}
              >
                Approve Application
              </button>
            )}
            {availableActions.includes('reject') && (
              <button
                type="button"
                className="erp-btn erp-btn-danger"
                disabled={busy || !reason.trim()}
                onClick={() => runMutation(() => api.rejectApplication(id, reason.trim(), etag), 'Application rejected.')}
              >
                Reject Application
              </button>
            )}
            {availableActions.includes('enrol') && !confirmEnrol && (
              <button
                type="button"
                className="erp-btn erp-btn-primary"
                disabled={busy}
                onClick={() => setConfirmEnrol(true)}
              >
                Enrol Student
              </button>
            )}
          </div>
          {availableActions.includes('enrol') && confirmEnrol && (
            <div className="erp-alert erp-alert-warning" role="dialog" aria-label="Confirm Student Enrolment" style={{ marginTop: '1rem', marginBottom: 0 }}>
              <p style={{ marginTop: 0 }}>
                <strong>Confirm Enrolment:</strong> This will generate an immutable public Student ID, create the master Student record, and generate initial fee demands.
              </p>
              <div className="erp-actions" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="erp-btn erp-btn-success"
                  disabled={busy}
                  onClick={async () => {
                    await runMutation(
                      () => api.enrolApplication(id, etag),
                      'Student enrolled successfully.',
                    );
                    setConfirmEnrol(false);
                  }}
                >
                  {busy ? 'Enrolling...' : 'Confirm Enrolment'}
                </button>
                <button
                  type="button"
                  className="erp-btn erp-btn-secondary"
                  disabled={busy}
                  onClick={() => setConfirmEnrol(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="erp-card">
        <h2>Status History</h2>
        <HistoryTimeline history={history} />
      </section>
    </div>
  );
}
