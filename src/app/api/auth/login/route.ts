import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserRecordByEmail, logAudit } from '@/infrastructure/repositories/parking-repository';
import { createSessionToken, setSessionCookie, verifyPassword } from '@/infrastructure/security/auth';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'INVALID_CREDENTIALS_FORMAT' }, { status: 400 });
    }

    const user = getUserRecordByEmail(parsed.data.email);
    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return NextResponse.json({ error: 'INVALID_CREDENTIALS' }, { status: 401 });
    }

    const token = createSessionToken({ id: user.id, role: user.role, email: user.email });
    await setSessionCookie(token);
    logAudit(user.id, 'USER_LOGIN', 'USER', String(user.id), { role: user.role });

    const { passwordHash: _ignored, ...publicUser } = user;
    return NextResponse.json({ user: publicUser });
  } catch (err) {
    console.error('Login error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
