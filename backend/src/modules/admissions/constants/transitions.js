import { AdmissionStatus } from '@prisma/client';

export const editableStatuses = Object.freeze([
  AdmissionStatus.DRAFT, AdmissionStatus.CHANGES_REQUESTED,
]);

export const studentTransitions = Object.freeze({
  submit: AdmissionStatus.SUBMITTED,
  withdraw: AdmissionStatus.WITHDRAWN,
});

export const officerTransitions = Object.freeze({
  startReview: [AdmissionStatus.SUBMITTED, AdmissionStatus.UNDER_REVIEW],
  requestChanges: [AdmissionStatus.UNDER_REVIEW, AdmissionStatus.CHANGES_REQUESTED],
  approve: [AdmissionStatus.UNDER_REVIEW, AdmissionStatus.APPROVED],
  reject: [AdmissionStatus.UNDER_REVIEW, AdmissionStatus.REJECTED],
});
