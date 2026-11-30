export const feesService = {
  async createDemand(_tx, _payload) {
    throw new Error('fees.createDemand not implemented in Phase 1 skeleton');
  },
  async cancelDemand(_tx, _payload) {
    throw new Error('fees.cancelDemand not implemented in Phase 1 skeleton');
  },
  async generateDemands(_tx, _payload) {
    throw new Error('fees.generateDemands not implemented in Phase 1 skeleton');
  },
  async getDemandByRef(_params, _tx) {
    throw new Error('fees.getDemandByRef not implemented in Phase 1 skeleton');
  },
  async previewFees(_params) {
    throw new Error('fees.previewFees not implemented in Phase 1 skeleton');
  },
  async getBalance(_studentId) {
    throw new Error('fees.getBalance not implemented in Phase 1 skeleton');
  },
  async getStatement(_studentId) {
    throw new Error('fees.getStatement not implemented in Phase 1 skeleton');
  },
  async isTypeCleared(_studentId, _type, _scope, _tx) {
    throw new Error('fees.isTypeCleared not implemented in Phase 1 skeleton');
  },
  async checkEligibility(_studentId, _purpose, _scope, _tx) {
    throw new Error('fees.checkEligibility not implemented in Phase 1 skeleton');
  },
};
