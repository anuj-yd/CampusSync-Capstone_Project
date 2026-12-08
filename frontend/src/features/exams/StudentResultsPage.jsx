import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { Link } from 'react-router-dom';
import {
  formatDate,
  formatMark,
  getRequestErrorMessage,
  getStudentResults,
} from './examsApi.js';
import './exams.css';

export function StudentResultsPage() {
  const { getToken } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getStudentResults(getToken));
    } catch (requestError) {
      setError(getRequestErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  if (loading) return <p role="status">Loading your published results...</p>;

  return (
    <section className="exam-results">
      <header className="exam-results__header">
        <div>
          <p className="exam-results__eyebrow">Student portal</p>
          <h1>Examination &amp; Results</h1>
          {data?.student && (
            <p>
              {data.student.name} {data.student.studentNo ? `· ${data.student.studentNo}` : ''}
            </p>
          )}
        </div>
      </header>

      {error ? (
        <div className="exam-results__message" role="alert">
          <p>{error}</p>
          <button type="button" onClick={loadResults}>Try again</button>
        </div>
      ) : data?.results?.length ? (
        <div className="exam-results__list">
          {data.results.map((result) => (
            <article className="exam-results__card" key={result.id}>
              <div className="exam-results__card-heading">
                <div>
                  <h2>{result.exam.name}</h2>
                  <p>
                    {result.exam.course.name} · Term {result.exam.term.ordinal} ·{' '}
                    {result.exam.academicYear.label} · Attempt {result.attemptNo}
                  </p>
                </div>
                <span className="exam-results__status">{result.resultStatus}</span>
              </div>
              <dl className="exam-results__summary">
                <div><dt>Total marks</dt><dd>{formatMark(result.totalMarks)}</dd></div>
                <div>
                  <dt>Percentage</dt>
                  <dd>{result.percentage == null ? '—' : `${formatMark(result.percentage)}%`}</dd>
                </div>
                <div><dt>Grade</dt><dd>{result.grade || '—'}</dd></div>
                <div><dt>Published</dt><dd>{formatDate(result.publishedAt)}</dd></div>
              </dl>
              <Link className="exam-results__link" to={`/portal/exams/results/${result.id}`}>
                View report card
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <p className="exam-results__message">
          No published examination results are available yet.
        </p>
      )}
    </section>
  );
}
