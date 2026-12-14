import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser, hashPassword } from '@/infrastructure/security/auth';
import {
  createUserRecord,
  listUsers,
  toggleUserActive,
} from '@/infrastructure/repositories';

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(64),
  fullName: z.string().min(3).max(80),
  phone: z.string().min(6).max(30),
  documentId: z.string().min(4).max(30),
  role: z.enum(['ADMIN', 'OPERATOR', 'CUSTOMER']),
  preferredLocale: z.enum(['es', 'en']).default('es'),
});

const patchUserSchema = z.object({
  userId: z.number().int().positive(),
  isActive: z.boolean(),
});

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'users:manage')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }
  return NextResponse.json({ users: await listUsers() });
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'users:manage')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const created = await createUserRecord({
      email: parsed.data.email,
      passwordHash: hashPassword(parsed.data.password),
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      documentId: parsed.data.documentId,
      role: parsed.data.role,
      preferredLocale: parsed.data.preferredLocale,
      actorId: user.id,
    });
    return NextResponse.json({ user: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
    return NextResponse.json(
      { error: msg },
      { status: msg.includes('UNIQUE') || msg.includes('duplicate key') ? 409 : 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'users:manage')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'VALIDATION_ERROR' }, { status: 400 });
    }
    if (parsed.data.userId === user.id && !parsed.data.isActive) {
      return NextResponse.json({ error: 'CANNOT_DEACTIVATE_SELF' }, { status: 400 });
    }
    const updated = await toggleUserActive(parsed.data.userId, parsed.data.isActive, user.id);
    return NextResponse.json({ user: updated });
  } catch (err) {
    console.error('Patch user error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
