import { prisma } from '@/lib/prisma';
import { jwtVerify } from 'jose';
import { verifyPassword } from '@/lib/passwordHash';

export interface SuperadminRecoveryOtp {
  code: string;
  expiresAt: number;
  attempts: number;
}

export interface SuperadminAuthConfig {
  username?: string;
  password?: string;
  recoveryTelegramBotToken?: string;
  recoveryTelegramChatId?: string;
  recoveryOtp?: SuperadminRecoveryOtp | null;
}

export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET || 'fallback-secret-key-for-development-only-change-me-in-production';
  return new TextEncoder().encode(secret);
};

export async function getSystemGlobalSettings(): Promise<{
  sysTenantId: string | null;
  settings: Record<string, any>;
}> {
  const sys = await prisma.tenant.findFirst({ where: { name: '__SYSTEM_GLOBAL_CONFIG__' } });
  return {
    sysTenantId: sys?.id || null,
    settings: (sys?.qrSettings && typeof sys.qrSettings === 'object' ? (sys.qrSettings as Record<string, any>) : {})
  };
}

export async function saveSystemGlobalSettings(patch: Record<string, any>) {
  const existing = await prisma.tenant.findFirst({ where: { name: '__SYSTEM_GLOBAL_CONFIG__' } });
  const currentSettings = (existing?.qrSettings && typeof existing.qrSettings === 'object')
    ? (existing.qrSettings as Record<string, any>)
    : {};
  const merged = { ...currentSettings, ...patch };

  if (!existing) {
    return prisma.tenant.create({
      data: {
        name: '__SYSTEM_GLOBAL_CONFIG__',
        plan: 'SYSTEM',
        status: 'ACTIVE',
        qrSettings: merged as any
      }
    });
  }
  return prisma.tenant.update({
    where: { id: existing.id },
    data: { qrSettings: merged as any }
  });
}

export async function getEffectiveSuperadminCredentials() {
  const { settings } = await getSystemGlobalSettings();
  const authCfg: SuperadminAuthConfig = (settings.superadminAuth && typeof settings.superadminAuth === 'object')
    ? settings.superadminAuth
    : {};

  const effectiveUsername = (
    authCfg.username?.trim() ||
    process.env.SUPERADMIN_USERNAME ||
    process.env.SUPERADMIN_EMAIL ||
    'superadmin'
  ).trim();

  const effectivePassword = (
    authCfg.password ||
    process.env.SUPERADMIN_PASSWORD ||
    'super123'
  );

  // Strictly scoped to Superadmin or global server env — never fall back to customer tenant tokens
  const recoveryTelegramBotToken = (
    authCfg.recoveryTelegramBotToken?.trim() ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ''
  ).trim();

  const recoveryTelegramChatId = (
    authCfg.recoveryTelegramChatId?.trim() ||
    process.env.TELEGRAM_CHAT_ID ||
    ''
  ).trim();

  return {
    authCfg,
    effectiveUsername,
    effectivePassword,
    recoveryTelegramBotToken,
    recoveryTelegramChatId
  };
}

export async function updateSuperadminAuthConfig(updates: Partial<SuperadminAuthConfig>) {
  const { settings } = await getSystemGlobalSettings();
  const currentAuth = (settings.superadminAuth && typeof settings.superadminAuth === 'object')
    ? (settings.superadminAuth as SuperadminAuthConfig)
    : {};
  const nextAuth: SuperadminAuthConfig = {
    ...currentAuth,
    ...updates
  };
  await saveSystemGlobalSettings({ superadminAuth: nextAuth });
  return nextAuth;
}

export async function verifySuperadminCredentials(inputUser: string, inputPassword: string): Promise<boolean> {
  const { effectiveUsername, effectivePassword } = await getEffectiveSuperadminCredentials();
  const normalizedInput = String(inputUser || '').trim().toLowerCase();
  // Always accept 'superadmin' as fallback login alias so the owner can never lock themselves out by forgetting a custom username
  const usernameOk =
    normalizedInput === effectiveUsername.toLowerCase() ||
    normalizedInput === 'superadmin';
  const passwordOk = verifyPassword(String(inputPassword || ''), effectivePassword);
  return Boolean(usernameOk && passwordOk);
}

export async function verifySuperadminToken(req: Request): Promise<boolean> {
  const authHeader = req.headers.get('authorization');
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  }
  if (!token) {
    const cookieHeader = req.headers.get('cookie') || '';
    const match = cookieHeader.match(/auth_token=([^;]+)/);
    if (match) token = match[1];
  }
  if (!token) return false;

  const { effectivePassword } = await getEffectiveSuperadminCredentials();
  if (verifyPassword(token, effectivePassword) || (process.env.NODE_ENV !== 'production' && token === 'super123')) {
    return true;
  }

  try {
    const verified = await jwtVerify(token, getJwtSecret());
    const payload = verified.payload as { role?: string };
    return payload.role === 'SUPERADMIN';
  } catch {
    return false;
  }
}

export async function sendTelegramMessage(botToken: string, chatId: string, text: string): Promise<boolean> {
  if (!botToken || !chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'Markdown' }),
      signal: AbortSignal.timeout(5000)
    });
    if (res.ok) return true;

    const fallbackRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: text.replace(/[*_`]/g, '') }),
      signal: AbortSignal.timeout(5000)
    });
    return fallbackRes.ok;
  } catch (e) {
    console.error('sendTelegramMessage error:', e);
    return false;
  }
}
