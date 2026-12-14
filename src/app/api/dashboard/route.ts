import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import { getDashboardSnapshot } from '@/infrastructure/repositories';

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  try {
    const snapshot = await getDashboardSnapshot(user);
    return NextResponse.json(snapshot);
  } catch (err) {
    console.error('Dashboard error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
