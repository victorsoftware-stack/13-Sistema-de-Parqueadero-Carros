import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserRecordByEmail, logAudit } from '@/infrastructure/repositories';
import { createSessionToken, setSessionCookie, verifyPassword } from '@/infrastructure/security/auth';
import { checkRateLimit, getClientIp } from '@/infrastructure/security/rate-limit';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`login:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'TOO_MANY_REQUESTS' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'INVALID_CREDENTIALS_FORMAT' }, { status: 400 });
    }

    const user = await getUserRecordByEmail(parsed.data.email);
    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return NextResponse.json({ error: 'INVALID_CREDENTIALS' }, { status: 401 });
    }

    const token = createSessionToken({ id: user.id, role: user.role, email: user.email });
    await setSessionCookie(token);
    await logAudit(user.id, 'USER_LOGIN', 'USER', String(user.id), { role: user.role });

    const { passwordHash: _ignored, ...publicUser } = user;
    return NextResponse.json({ user: publicUser });
  } catch (err) {
    console.error('Login error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
