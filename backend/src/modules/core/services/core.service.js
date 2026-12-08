import { coreRepository } from '../repositories/core.repository.js';

export const coreService = {
  async getUserByClerkId(clerkUserId) {
    return coreRepository.user.findByClerkUserId(clerkUserId);
  },
  async getStudent(_id, _tx) {
    throw new Error('core.getStudent not implemented in Phase 1 skeleton');
  },
  async getStudentByUserId(_userId, _tx) {
    throw new Error('core.getStudentByUserId not implemented in Phase 1 skeleton');
  },
  async searchStudents(_filters) {
    throw new Error('core.searchStudents not implemented in Phase 1 skeleton');
  },
  async listCourses() {
    throw new Error('core.listCourses not implemented in Phase 1 skeleton');
  },
  async listSubjects(_filters) {
    throw new Error('core.listSubjects not implemented in Phase 1 skeleton');
  },
  async getAcademicTerm(_id) {
    throw new Error('core.getAcademicTerm not implemented in Phase 1 skeleton');
  },
  async writeAuditLog(tx, entry) {
    if (!tx) {
      throw new Error('core.writeAuditLog requires a Prisma transaction client (tx)');
    }
    const { userId, action, entity, entityId, before = null, after = null } = entry;
    return tx.auditLog.create({
      data: {
        userId,
        action,
        entity,
        entityId,
        before,
        after,
      },
    });
  },
  async nextSequence(_tx, _params) {
    throw new Error('core.nextSequence not implemented in Phase 1 skeleton');
  },
};
