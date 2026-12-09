import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import {
  getEffectiveSuperadminCredentials,
  sendTelegramMessage,
  updateSuperadminAuthConfig
} from '@/lib/superadminAuth';
import { hashPassword } from '@/lib/passwordHash';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action } = body;

    if (action === 'REQUEST_RECOVERY') {
      const rl = checkRateLimit(`rec_req:${getClientIp(req)}`, 10, 10 * 60 * 1000);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: `יותר מדי בקשות שחזור. נסה שוב בעוד ${rl.retryAfterSec} שניות.` },
          { status: 429 }
        );
      }
      const identifier = String(body.identifier || '').trim();
      const mode = body.mode === 'superadmin' ? 'superadmin' : 'auto';
      const {
        effectiveUsername,
        recoveryTelegramBotToken,
        recoveryTelegramChatId
      } = await getEffectiveSuperadminCredentials();

      const lowerId = identifier.toLowerCase();
      const isSuperadminRequest =
        mode === 'superadmin' ||
        lowerId === 'superadmin' ||
        lowerId === effectiveUsername.toLowerCase();

      if (isSuperadminRequest) {
        const otpCode = String(crypto.randomInt(100000, 1000000));
        await updateSuperadminAuthConfig({
          recoveryOtp: {
            code: otpCode,
            expiresAt: Date.now() + OTP_TTL_MS,
            attempts: 0
          }
        });

        if (recoveryTelegramBotToken && recoveryTelegramChatId) {
          const msg =
            `🔐 *שחזור גישה לסופראדמין — HCL SaaS*\n\n` +
            `👤 *שם משתמש נוכחי:* \`${effectiveUsername}\` _(או \`superadmin\`)_\n` +
            `🔑 *קוד אימות חד-פעמי (תקף ל-10 דקות):* \`${otpCode}\`\n\n` +
            `הזן את הקוד באתר כדי להגדיר סיסמה חדשה.`;
          const sent = await sendTelegramMessage(recoveryTelegramBotToken, recoveryTelegramChatId, msg);
          if (sent) {
            return NextResponse.json({
              status: 'otp_sent',
              targetType: 'superadmin',
              channel: 'telegram'
            });
          }
        }

        return NextResponse.json({
          status: 'no_telegram_configured',
          targetType: 'superadmin',
          hasRecoveryKeyEnv: Boolean(process.env.SUPERADMIN_RECOVERY_KEY)
        });
      }

      // Tenant Admin branch
      if (!identifier) {
        return NextResponse.json(
          { error: 'נא להזין אימייל, שם משתמש או טלפון לזיהוי' },
          { status: 400 }
        );
      }

      let adminUser = await prisma.user.findFirst({
        where: {
          role: 'ADMIN',
          email: { equals: identifier, mode: 'insensitive' }
        },
        include: { tenant: true }
      });

      let matchedTenant = adminUser?.tenant || null;

      if (!adminUser) {
        matchedTenant = await prisma.tenant.findFirst({
          where: {
            NOT: { name: '__SYSTEM_GLOBAL_CONFIG__' },
            OR: [
              { contactEmail: { equals: identifier, mode: 'insensitive' } },
              { contactPhone: identifier }
            ]
          },
          include: {
            users: {
              where: { role: 'ADMIN' },
              orderBy: { createdAt: 'asc' },
              take: 1
            }
          }
        });
        if (matchedTenant && (matchedTenant as any).users?.length > 0) {
          adminUser = { ...(matchedTenant as any).users[0], tenant: matchedTenant };
        }
      }

      if (
        matchedTenant &&
        adminUser &&
        matchedTenant.telegramBotToken &&
        matchedTenant.telegramChatId
      ) {
        const otpCode = String(crypto.randomInt(100000, 1000000));
        const currentQr =
          matchedTenant.qrSettings && typeof matchedTenant.qrSettings === 'object'
            ? (matchedTenant.qrSettings as Record<string, any>)
            : {};

        await prisma.tenant.update({
          where: { id: matchedTenant.id },
          data: {
            qrSettings: {
              ...currentQr,
              adminRecoveryOtp: {
                code: otpCode,
                expiresAt: Date.now() + OTP_TTL_MS,
                attempts: 0,
                adminUserId: adminUser.id
              }
            } as any
          }
        });

        const msg =
          `🔐 *שחזור סיסמת מנהל — ${matchedTenant.name}*\n\n` +
          `👤 *שם משתמש לכניסה:* \`${adminUser.email || '-'}\`\n` +
          `🔑 *קוד אימות (תקף ל-10 דקות):* \`${otpCode}\`\n\n` +
          `הזן את הקוד במסך השחזור כדי לאפס את הסיסמה.`;

        const sent = await sendTelegramMessage(
          matchedTenant.telegramBotToken,
          matchedTenant.telegramChatId,
          msg
        );

        if (sent) {
          return NextResponse.json({
            status: 'otp_sent',
            targetType: 'tenant',
            tenantId: matchedTenant.id,
            channel: 'telegram'
          });
        }
      }

      // Fallback: Create recovery lead ticket & notify Superadmin Telegram if configured
      await prisma.lead.create({
        data: {
          name: `[בקשת שחזור סיסמה] ${identifier}`,
          phone: matchedTenant?.contactPhone || identifier,
          email: matchedTenant?.contactEmail || (identifier.includes('@') ? identifier : null),
          company: matchedTenant?.name || 'שחזור גישה מהאתר',
          status: 'NEW'
        }
      });

      if (recoveryTelegramBotToken && recoveryTelegramChatId) {
        await sendTelegramMessage(
          recoveryTelegramBotToken,
          recoveryTelegramChatId,
          `🆘 *בקשת שחזור גישה חדשה מהאתר*\nמזהה שהוזן: \`${identifier}\`\nארגון: ${matchedTenant?.name || 'לא זוהה אוטומטית'}`
        );
      }

      return NextResponse.json({
        status: 'ticket_created',
        targetType: 'tenant'
      });
    }

    if (action === 'VERIFY_OTP_AND_RESET') {
      const rl = checkRateLimit(`rec_ver:${getClientIp(req)}`, 15, 10 * 60 * 1000);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: `יותר מדי ניסיונות. נסה שוב בעוד ${rl.retryAfterSec} שניות.` },
          { status: 429 }
        );
      }
      const targetType = body.targetType === 'superadmin' ? 'superadmin' : 'tenant';
      const newPassword = String(body.newPassword || '').trim();
      const otp = String(body.otp || '').trim();
      const recoveryKey = String(body.recoveryKey || '').trim();

      if (newPassword.length < 4) {
        return NextResponse.json(
          { error: 'הסיסמה החדשה חייבת להכיל לפחות 4 תווים' },
          { status: 400 }
        );
      }

      if (targetType === 'superadmin') {
        const { authCfg, effectiveUsername } = await getEffectiveSuperadminCredentials();
        const serverRecoveryKey = (process.env.SUPERADMIN_RECOVERY_KEY || '').trim();
        const usedRecoveryKey = Boolean(serverRecoveryKey && recoveryKey && recoveryKey === serverRecoveryKey);

        if (!usedRecoveryKey) {
          const savedOtp = authCfg.recoveryOtp;
          if (!savedOtp || !savedOtp.code) {
            return NextResponse.json({ error: 'לא נשלח קוד אימות פעיל. בקש קוד חדש.' }, { status: 400 });
          }
          if (Date.now() > savedOtp.expiresAt) {
            await updateSuperadminAuthConfig({ recoveryOtp: null });
            return NextResponse.json({ error: 'פג תוקף קוד האימות. בקש קוד חדש.' }, { status: 400 });
          }
          if ((savedOtp.attempts || 0) >= MAX_OTP_ATTEMPTS) {
            await updateSuperadminAuthConfig({ recoveryOtp: null });
            return NextResponse.json({ error: 'יותר מדי ניסיונות שגויים. בקש קוד חדש.' }, { status: 429 });
          }
          if (!otp || otp !== savedOtp.code) {
            await updateSuperadminAuthConfig({
              recoveryOtp: { ...savedOtp, attempts: (savedOtp.attempts || 0) + 1 }
            });
            return NextResponse.json({ error: 'קוד האימות שגוי' }, { status: 400 });
          }
        }

        await updateSuperadminAuthConfig({
          password: hashPassword(newPassword),
          recoveryOtp: null
        });

        return NextResponse.json({
          status: 'password_updated',
          username: effectiveUsername
        });
      }

      // Tenant Admin verification
      const tenantId = String(body.tenantId || '').trim();
      if (!tenantId || !otp) {
        return NextResponse.json({ error: 'חסרים פרטי אימות' }, { status: 400 });
      }

      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) {
        return NextResponse.json({ error: 'ארגון לא נמצא' }, { status: 404 });
      }

      const currentQr =
        tenant.qrSettings && typeof tenant.qrSettings === 'object'
          ? (tenant.qrSettings as Record<string, any>)
          : {};
      const savedOtp = currentQr.adminRecoveryOtp;

      if (!savedOtp || !savedOtp.code || !savedOtp.adminUserId) {
        return NextResponse.json({ error: 'לא נמצאה בקשת איפוס פעילה' }, { status: 400 });
      }
      if (Date.now() > savedOtp.expiresAt) {
        const nextQr = { ...currentQr };
        delete nextQr.adminRecoveryOtp;
        await prisma.tenant.update({ where: { id: tenantId }, data: { qrSettings: nextQr as any } });
        return NextResponse.json({ error: 'פג תוקף קוד האימות. בקש קוד חדש.' }, { status: 400 });
      }
      if ((savedOtp.attempts || 0) >= MAX_OTP_ATTEMPTS) {
        const nextQr = { ...currentQr };
        delete nextQr.adminRecoveryOtp;
        await prisma.tenant.update({ where: { id: tenantId }, data: { qrSettings: nextQr as any } });
        return NextResponse.json({ error: 'יותר מדי ניסיונות שגויים. בקש קוד חדש.' }, { status: 429 });
      }
      if (otp !== savedOtp.code) {
        await prisma.tenant.update({
          where: { id: tenantId },
          data: {
            qrSettings: {
              ...currentQr,
              adminRecoveryOtp: { ...savedOtp, attempts: (savedOtp.attempts || 0) + 1 }
            } as any
          }
        });
        return NextResponse.json({ error: 'קוד האימות שגוי' }, { status: 400 });
      }

      const updatedUser = await prisma.user.update({
        where: { id: savedOtp.adminUserId },
        data: { password: hashPassword(newPassword) }
      });

      const nextQr = { ...currentQr };
      delete nextQr.adminRecoveryOtp;
      await prisma.tenant.update({
        where: { id: tenantId },
        data: { qrSettings: nextQr as any }
      });

      return NextResponse.json({
        status: 'password_updated',
        username: updatedUser.email || ''
      });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    console.error('Recover API Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
