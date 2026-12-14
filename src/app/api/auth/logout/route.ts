import { NextResponse } from 'next/server';
import { clearSessionCookie, getAuthenticatedUser } from '@/infrastructure/security/auth';
import { logAudit } from '@/infrastructure/repositories';

export async function POST() {
  const user = await getAuthenticatedUser();
  if (user) {
    await logAudit(user.id, 'USER_LOGOUT', 'USER', String(user.id), {});
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
