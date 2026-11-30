import { conflict, forbidden, unauthorized } from '../../../common/errors/AppError.js';
import { coreRepository } from '../repositories/core.repository.js';

const identityConflict = () => conflict('Identity requires administrator review', 'IDENTITY_CONFLICT');

export function createIdentityResolver({ repository = coreRepository, loadProfile }) {
  return async function resolveIdentity(clerkUserId) {
    const existing = await repository.findIdentity(clerkUserId);
    if (existing) return existing;
    const profile = await loadProfile(clerkUserId);
    if (profile?.id !== clerkUserId) throw unauthorized();
    const primary = profile.emailAddresses?.find(({ id }) => id === profile.primaryEmailAddressId);
    const email = primary?.emailAddress?.trim().toLowerCase();
    if (!email || primary.verification?.status !== 'verified') {
      throw forbidden('A verified primary email is required');
    }
    const emailOwner = await repository.findIdentityByEmail(email);
    if (emailOwner && emailOwner.clerkUserId !== clerkUserId) {
      throw identityConflict();
    }
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() || 'Student';
    try {
      return await repository.createStudentIdentity({ clerkUserId, email, name });
    } catch (error) {
      if (error?.code !== 'P2002') throw error;
      const winner = await repository.findIdentity(clerkUserId);
      if (winner) return winner;
      throw identityConflict();
    }
  };
}
