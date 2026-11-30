export const coreService = {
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
  async writeAuditLog(_tx, _entry) {
    throw new Error('core.writeAuditLog not implemented in Phase 1 skeleton');
  },
  async nextSequence(_tx, _params) {
    throw new Error('core.nextSequence not implemented in Phase 1 skeleton');
  },
};
