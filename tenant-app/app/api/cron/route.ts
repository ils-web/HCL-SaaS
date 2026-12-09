import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { prisma } from '@/lib/prisma';
import { getJwtSecret, getSystemGlobalSettings, saveSystemGlobalSettings } from '@/lib/superadminAuth';

const CRON_COOLDOWN_MS = 15 * 60 * 1000;
let lastCronExecutedAt = 0;

async function authorizeCronCaller(req: Request): Promise<{ ok: boolean; canForce: boolean }> {
  const authHeader = req.headers.get('authorization') || '';
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return { ok: true, canForce: true };
  }

  const cookieHeader = req.headers.get('cookie') || '';
  const match = cookieHeader.match(/auth_token=([^;]+)/);
  const cookieToken = match ? match[1] : '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = bearerToken || cookieToken;

  if (!token) return { ok: false, canForce: false };

  try {
    const verified = await jwtVerify(token, getJwtSecret());
    const role = (verified.payload as { role?: string }).role;
    if (role === 'SUPERADMIN') return { ok: true, canForce: true };
    if (role === 'ADMIN') return { ok: true, canForce: false };
  } catch {
    return { ok: false, canForce: false };
  }

  return { ok: false, canForce: false };
}

export async function GET(req: Request) {
  try {
    const auth = await authorizeCronCaller(req);
    if (!auth.ok) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const forceRun = auth.canForce && searchParams.get('force') === '1';
    const nowMs = Date.now();

    if (!forceRun && nowMs - lastCronExecutedAt < CRON_COOLDOWN_MS) {
      const nextInSec = Math.ceil((CRON_COOLDOWN_MS - (nowMs - lastCronExecutedAt)) / 1000);
      return NextResponse.json({ status: 'throttled', nextInSec });
    }

    const { settings: globalSettings } = await getSystemGlobalSettings();
    const persistedLastRun = Number(globalSettings.lastCronExecutedAt || 0);
    if (!forceRun && persistedLastRun && nowMs - persistedLastRun < CRON_COOLDOWN_MS) {
      lastCronExecutedAt = persistedLastRun;
      const nextInSec = Math.ceil((CRON_COOLDOWN_MS - (nowMs - persistedLastRun)) / 1000);
      return NextResponse.json({ status: 'throttled', nextInSec });
    }

    lastCronExecutedAt = nowMs;
    await saveSystemGlobalSettings({ lastCronExecutedAt: nowMs });

    const fortyEightHoursAgo = new Date(nowMs - 48 * 60 * 60 * 1000);
    const fifteenDaysAgo = new Date(nowMs - 15 * 24 * 60 * 60 * 1000);
    const sixMonthsAgo = new Date(nowMs - 180 * 24 * 60 * 60 * 1000);
    
    // Auto-clear photos older than 15 days per license agreement
    await prisma.task.updateMany({
      where: {
        createdAt: { lt: fifteenDaysAgo },
        OR: [
          { photoUrl: { not: null } },
          { afterPhotoUrl: { not: null } }
        ]
      },
      data: {
        photoUrl: null,
        afterPhotoUrl: null
      }
    });

    // Auto-clean tasks older than 180 days to prevent DB bloat
    const deletedOldTasks = await prisma.task.deleteMany({
      where: {
        createdAt: {
          lt: sixMonthsAgo
        }
      }
    });
    
    // Auto-close any ghost "הכל תקין" tasks that might have ended up in IN_PROGRESS/NEW so they never spam Telegram
    await prisma.task.updateMany({
      where: {
        status: { in: ['NEW', 'IN_PROGRESS'] },
        customDefectName: { contains: 'הכל תקין' }
      },
      data: {
        status: 'COMPLETED',
        lastWarnedAt: new Date()
      }
    });

    // Find tasks that are IN_PROGRESS, older than 48h, real defects, and haven't been warned yet (cap batch to prevent timeout)
    const overdueTasks = await prisma.task.findMany({
      where: {
        status: 'IN_PROGRESS',
        createdAt: {
          lt: fortyEightHoursAgo
        },
        lastWarnedAt: null,
        OR: [
          { customDefectName: null },
          { customDefectName: { not: { contains: 'הכל תקין' } } }
        ]
      },
      include: {
        tenant: true,
        worker: true,
        system: true,
        area: true,
        department: true
      },
      orderBy: { createdAt: 'asc' },
      take: 25
    });

    if (overdueTasks.length === 0) {
      return NextResponse.json({ status: 'success', message: 'No overdue tasks found' });
    }

    // Atomically claim tasks BEFORE calling Telegram so concurrent /api/cron calls or slow Telegram responses NEVER cause duplicate spam!
    const claimedTasks: typeof overdueTasks = [];
    const nowDate = new Date();
    for (const task of overdueTasks) {
      const claimed = await prisma.task.updateMany({
        where: { id: task.id, lastWarnedAt: null },
        data: { lastWarnedAt: nowDate }
      });
      if (claimed.count > 0) {
        claimedTasks.push(task);
      }
    }

    let sentCount = 0;
    await Promise.all(
      claimedTasks.map(async (task) => {
        const tenant = task.tenant;
        if (!tenant?.telegramBotToken || !tenant?.telegramChatId) return;

        const text = `🚨 *Внимание! Задача не закрыта > 48 часов!*\n\n`
          + `*Отделение:* ${task.department?.name || 'כללי'}\n`
          + `*Комната:* ${task.room || '-'}\n`
          + `*Дефект:* ${task.system?.name || task.customDefectName || 'Не указано'}\n`
          + `*Проблема:* ${task.notes || 'Нет'}\n`
          + `*Команда/Рабочий:* ${task.worker?.name || 'Не назначен'}\n`
          + `*Дата создания:* ${task.createdAt.toLocaleString('ru-RU', { timeZone: 'Asia/Jerusalem' })}`;

        try {
          const res = await fetch(`https://api.telegram.org/bot${tenant.telegramBotToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: tenant.telegramChatId,
              text,
              parse_mode: 'Markdown'
            }),
            signal: AbortSignal.timeout(4000)
          });
          if (!res.ok) {
            await fetch(`https://api.telegram.org/bot${tenant.telegramBotToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: tenant.telegramChatId,
                text: text.replace(/[*_`]/g, '')
              }),
              signal: AbortSignal.timeout(4000)
            });
          }
          sentCount++;
        } catch (e) {
          console.error("Failed to send TG message for task", task.id, e);
        }
      })
    );

    return NextResponse.json({ 
      status: 'success', 
      warnedCount: claimedTasks.length,
      sentCount,
      deletedOldCount: deletedOldTasks.count 
    });
  } catch(error: any) {
    console.error("Cron error", error);
    return NextResponse.json({ status: 'error', message: error.message }, { status: 500 });
  }
}
