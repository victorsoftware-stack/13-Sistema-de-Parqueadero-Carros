import { NextResponse } from 'next/server';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import { completeSessionExit } from '@/infrastructure/repositories/parking-repository';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'sessions:checkout')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  const { id } = await context.params;
  const sessionId = Number(id);
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    return NextResponse.json({ error: 'INVALID_SESSION_ID' }, { status: 400 });
  }

  try {
    const session = completeSessionExit(sessionId, user.id);
    return NextResponse.json({ session });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
    const statusMap: Record<string, number> = {
      SESSION_NOT_FOUND: 404,
      SESSION_MUST_BE_PAID_FIRST: 409,
    };
    return NextResponse.json({ error: msg }, { status: statusMap[msg] ?? 500 });
  }
}
