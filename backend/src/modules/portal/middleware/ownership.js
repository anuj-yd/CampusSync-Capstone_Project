import { requireEnrolledStudent, requireOwnership } from '../../../common/auth/clerkAuth.js';

const requireLinkedProfile = requireOwnership(({ user, params }) =>
  typeof params.studentId === 'string' && params.studentId === String(user.student.id));

export function requireOwnStudentProfile(req, res, next) {
  return requireEnrolledStudent(req, res, (error) => {
    if (error) return next(error);
    return requireLinkedProfile(req, res, next);
  });
}
