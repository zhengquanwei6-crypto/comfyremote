import { z } from 'zod';

import type { Role } from '../constants';

// ---------- DTO schemas ----------

export const registerDtoSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(128),
    displayName: z.string().trim().min(1).max(64).optional(),
  })
  .strict();
export type RegisterDto = z.infer<typeof registerDtoSchema>;

export const loginDtoSchema = z
  .object({
    email: z.string().trim().email().max(254),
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
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface Session {
  accessToken: string;
  accessTokenExpiresAt: string;
  tokenType: 'Bearer';
}

export interface AuthSessionResponse {
  user: Me;
  session: Session;
}

export interface AuthMeResponse {
  user: Me;
}
