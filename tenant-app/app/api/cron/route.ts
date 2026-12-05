import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// Using shared prisma singleton

export async function GET(req: Request) {
  try {
    const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const fifteenDaysAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
    const sixMonthsAgo = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
    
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
