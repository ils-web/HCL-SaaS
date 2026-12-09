import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SignJWT } from 'jose';
import { getJwtSecret, verifySuperadminCredentials } from '@/lib/superadminAuth';
import { hashPassword, isPasswordHashed, verifyPassword } from '@/lib/passwordHash';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(`login:${getClientIp(req)}`, 25, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `יותר מדי ניסיונות התחברות. נסה שוב בעוד ${rl.retryAfterSec} שניות.` },
        { status: 429 }
      );
    }

    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
    }

    let userRole = '';
    let userTenantId = '';
    let userId = '';

    const isSuperadminUser = await verifySuperadminCredentials(String(email), String(password));

    if (isSuperadminUser) {
      userRole = 'SUPERADMIN';
      userId = 'superadmin-id';
      userTenantId = 'all';
    } else {
      const user = await prisma.user.findUnique({ where: { email } });

      if (!user || !verifyPassword(String(password), user.password)) {
        return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
      }

      if (user.role !== 'ADMIN' && user.role !== 'SUPERADMIN') {
        return NextResponse.json({ error: 'Access denied. Admin role required.' }, { status: 403 });
      }

      // Zero-downtime transparent password hash upgrade for legacy plaintext users
      if (user.password && !isPasswordHashed(user.password)) {
        prisma.user
          .update({
            where: { id: user.id },
            data: { password: hashPassword(String(password)) }
          })
          .catch(() => {});
      }

      userRole = user.role;
      userTenantId = user.tenantId;
      userId = user.id;
    }

    const token = await new SignJWT({ id: userId, role: userRole, tenantId: userTenantId })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('30d')
      .sign(getJwtSecret());

    const response = NextResponse.json({ success: true, token, role: userRole, tenantId: userTenantId });

    response.cookies.set({
      name: 'auth_token',
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30 // 30 days persistent session
    });

    return response;

  } catch (error) {
    console.error('Auth API Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true, message: 'Logged out successfully' });
  response.cookies.set({
    name: 'auth_token',
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0
  });
  return response;
}

