import { z } from 'zod';

import type { Me } from './auth';

// ---------- Admin: User management ----------

export const listUsersQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().min(1).optional(),
  })
  .strict();
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export interface ListUsersResponse {
  items: Me[];
  nextCursor: string | null;
}

export const updateUserDtoSchema = z
  .object({
    displayName: z.string().trim().min(1).max(64).optional(),
    role: z.enum(['USER', 'ADMIN']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, {
    message: 'At least one field must be provided.',
  });
export type UpdateUserDto = z.infer<typeof updateUserDtoSchema>;
