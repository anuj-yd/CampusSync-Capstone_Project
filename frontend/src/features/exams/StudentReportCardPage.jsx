import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { Link, useParams } from 'react-router-dom';
import {
  formatDate,
  formatMark,
  getRequestErrorMessage,
  getStudentReportCard,
} from './examsApi.js';
import './exams.css';

export function StudentReportCardPage() {
  const { getToken } = useAuth();
  const { resultId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadReportCard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getStudentReportCard(getToken, resultId));
    } catch (requestError) {
      setError(getRequestErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [getToken, resultId]);

  useEffect(() => {
    loadReportCard();
  }, [loadReportCard]);

  if (loading) return <p role="status">Loading your report card...</p>;

  if (error) {
    return (
      <section className="exam-results">
        <p className="exam-results__message" role="alert">{error}</p>
        <Link to="/portal/exams">Back to Examination &amp; Results</Link>
      </section>
    );
  }

  const { student, result } = data;
  return (
    <section className="exam-results">
      <Link className="exam-results__back" to="/portal/exams">
        ← Back to Examination &amp; Results
      </Link>
      <article className="report-card">
        <header className="report-card__header">
          <p className="exam-results__eyebrow">CampusSync · Student report card</p>
          <h1>{result.exam.name}</h1>
          <p>
            {result.exam.course.name} · Term {result.exam.term.ordinal} ·{' '}
            {result.exam.academicYear.label} · Attempt {result.attemptNo}
          </p>
        </header>

        <dl className="report-card__student">
          <div><dt>Student</dt><dd>{student.name}</dd></div>
          <div><dt>Student number</dt><dd>{student.studentNo}</dd></div>
          <div><dt>Course</dt><dd>{student.course.name}</dd></div>
          <div><dt>Published</dt><dd>{formatDate(result.publishedAt)}</dd></div>
        </dl>

        <div className="report-card__table-wrap">
          <table className="report-card__table">
            <thead>
              <tr><th>Subject</th><th>Marks obtained</th><th>Attendance</th></tr>
            </thead>
            <tbody>
              {result.marks.map((mark) => (
                <tr key={mark.schedule.subject.code}>
                  <td>{mark.schedule.subject.name} <span>({mark.schedule.subject.code})</span></td>
                  <td>{mark.isAbsent ? '—' : formatMark(mark.marksObtained)}</td>
                  <td>{mark.isAbsent ? 'Absent' : 'Present'}</td>
                </tr>
              ))}
              {result.marks.length === 0 && (
                <tr><td colSpan="3">No subject marks are available for this result.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <dl className="report-card__totals">
          <div><dt>Total marks</dt><dd>{formatMark(result.totalMarks)}</dd></div>
          <div>
            <dt>Percentage</dt>
            <dd>{result.percentage == null ? '—' : `${formatMark(result.percentage)}%`}</dd>
          </div>
          <div><dt>Grade</dt><dd>{result.grade || '—'}</dd></div>
          <div><dt>Result</dt><dd>{result.resultStatus}</dd></div>
        </dl>
      </article>
    </section>
  );
}
