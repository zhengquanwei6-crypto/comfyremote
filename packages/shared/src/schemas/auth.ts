import { z } from 'zod';

import type { PlanTier, Role } from '../constants';

// ---------- DTO schemas ----------

export const registerDtoSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(128),
    displayName: z.string().trim().min(1).max(64).optional(),
    inviteCode: z.string().trim().min(3).max(32).optional(),
  })
  .strict();
export type RegisterDto = z.infer<typeof registerDtoSchema>;

export const loginDtoSchema = z
  .object({
    email: z.string().trim().min(1).max(254),
    password: z.string().min(1).max(128),
  })
  .strict();
export type LoginDto = z.infer<typeof loginDtoSchema>;

// ---------- Response types ----------

export interface Me {
  id: string;
  email: string;
  displayName: string | null;
  role: Role;
  planTier: PlanTier;
  planExpiresAt: string | null;
  isActive: boolean;
  capabilities: {
    canSubmitCustomNodes: boolean;
  };
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface Session {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  tokenType: 'Bearer';
}

export interface AuthSessionResponse {
  user: Me;
  session: Session;
}

export const refreshDtoSchema = z
  .object({
    refreshToken: z.string().min(1),
  })
  .strict();
export type RefreshDto = z.infer<typeof refreshDtoSchema>;

export const updateProfileDtoSchema = z
  .object({
    displayName: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, {
    message: 'At least one field must be provided.',
  });
export type UpdateProfileDto = z.infer<typeof updateProfileDtoSchema>;

export const changePasswordDtoSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8).max(128),
  })
  .strict();
export type ChangePasswordDto = z.infer<typeof changePasswordDtoSchema>;

export interface AuthMeResponse {
  user: Me;
}
