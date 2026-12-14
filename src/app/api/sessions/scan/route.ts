import { NextResponse } from 'next/server';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import { lookupSessionByQrOrCode } from '@/infrastructure/repositories';

export async function GET(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'sessions:read_all')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code') ?? '';
  if (code.trim().length < 3) {
    return NextResponse.json({ error: 'CODE_TOO_SHORT' }, { status: 400 });
  }

  try {
    const session = await lookupSessionByQrOrCode(code);
    if (!session) {
      return NextResponse.json({ found: false, session: null });
    }
    return NextResponse.json({ found: true, session });
  } catch (err) {
    console.error('QR scan lookup error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
