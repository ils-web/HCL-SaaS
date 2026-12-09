import { NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getGlobalConfig } from '@/app/api/superadmin/route';
import { jwtVerify } from 'jose';
import * as webpush from 'web-push';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || 'BJHfPPBGed7WgX_eqBuv4kTn2u11RXH74srBscnw7V_V28jMpqn-hy8pmf69FWyOL-btG80_owJbNatudlPzbDU';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || 'YWHKzayQguTpqlgh3vTkKGuwvtQjLm0I-CcXLezFvlY';

try {
  webpush.setVapidDetails(
    'mailto:support@hcl-saas.com',
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
  );
} catch (err) {
  console.error('VAPID initialization warning:', err);
}

// Using shared prisma singleton

const SUPERADMIN_PASSWORD = process.env.SUPERADMIN_PASSWORD || "super123";

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET || 'fallback-secret-key-for-development-only-change-me-in-production';
  return new TextEncoder().encode(secret);
};

async function verifyAdminAuth(request: Request, tenantId: string): Promise<boolean> {
  try {
    let token = '';
    const authHeader = request.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    }
    if (!token) {
      const cookieHeader = request.headers.get('cookie') || '';
      const match = cookieHeader.match(/(?:^|;\s*)auth_token=([^;]+)/);
      if (match) token = decodeURIComponent(match[1]);
    }
    if (!token) return false;
    if (token === SUPERADMIN_PASSWORD) return true;

    const verified = await jwtVerify(token, getJwtSecret());
    const payload = verified.payload as { role?: string; tenantId?: string };
    if (payload.role === 'SUPERADMIN') return true;
    if (payload.role === 'ADMIN' && payload.tenantId === tenantId) return true;
    return false;
  } catch (e) {
    return false;
  }
}

function deriveDefaultInspectorPin(tenantId: string): string {
  let hash = 0;
  for (let i = 0; i < tenantId.length; i++) {
    hash = (hash * 31 + tenantId.charCodeAt(i)) % 9000;
  }
  return String(Math.abs(hash) + 1000).slice(0, 4);
}

function getNormalizedQrSettings(tenant: any) {
  const raw = (tenant?.qrSettings && typeof tenant.qrSettings === 'object') ? (tenant.qrSettings as any) : {};
  const defaultPin = '2580';
  return {
    mode: raw.mode || '24/7',
    start: raw.start || '08:00',
    end: raw.end || '17:00',
    autoAssignQrToWorker: raw.autoAssignQrToWorker !== undefined ? Boolean(raw.autoAssignQrToWorker) : true,
    qrDutyWorkerIds: Array.isArray(raw.qrDutyWorkerIds) ? raw.qrDutyWorkerIds : [],
    dutyWorkersByTeam: (raw.dutyWorkersByTeam && typeof raw.dutyWorkersByTeam === 'object') ? raw.dutyWorkersByTeam : {},
    inspectorPin: raw.inspectorPin ? String(raw.inspectorPin).trim() : defaultPin,
    requireInspectorPin: raw.requireInspectorPin !== undefined ? Boolean(raw.requireInspectorPin) : true,
    inspectorDevices: Array.isArray(raw.inspectorDevices) ? raw.inspectorDevices : [],
    workerPushSubscriptions: Array.isArray(raw.workerPushSubscriptions) ? raw.workerPushSubscriptions : [],
    hiddenQrDepartments: Array.isArray(raw.hiddenQrDepartments)
      ? raw.hiddenQrDepartments.filter((x: any) => typeof x === 'string' && x.trim())
      : []
  };
}

const israelDateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jerusalem',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

function formatIsraelDateStr(date: Date): string {
  const parts = israelDateTimeFmt.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : (map.hour || '00');
  return `${map.day}/${map.month}/${map.year} ${hour}:${map.minute}`;
}

async function findOrCreateDepartmentAtomic(tenantId: string, rawName: string) {
  const cleanName = (rawName || 'כללי').trim() || 'כללי';
  const existing = await prisma.department.findFirst({ where: { tenantId, name: cleanName } });
  if (existing) return existing;

  return prisma.$transaction(async (tx) => {
    const lockKey = `dept:${tenantId}:${cleanName}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    const recheck = await tx.department.findFirst({ where: { tenantId, name: cleanName } });
    if (recheck) return recheck;
    return tx.department.create({ data: { tenantId, name: cleanName } });
  });
}

async function updateTenantQrSettingsAtomic(
  tId: string,
  mutator: (rawQr: Record<string, any>, normQr: ReturnType<typeof getNormalizedQrSettings>) => Record<string, any>
) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; qrSettings: any }>>`
      SELECT "id", "qrSettings"
      FROM "Tenant"
      WHERE "id" = ${tId}
      FOR UPDATE
    `;
    const row = rows[0];
    const rawQr = (row?.qrSettings && typeof row.qrSettings === 'object')
      ? { ...(row.qrSettings as Record<string, any>) }
      : {};
    const normQr = getNormalizedQrSettings({ id: tId, qrSettings: rawQr });
    const nextQr = mutator(rawQr, normQr);
    await tx.tenant.update({
      where: { id: tId },
      data: { qrSettings: nextQr as any }
    });
    return nextQr;
  });
}

function matchTeamByQrCategory(categoryName: string, teamsDb: { id: string; name: string }[]) {
  if (!categoryName || !teamsDb.length) return null;
  const cleanCat = categoryName.trim().toLowerCase();
  const cleanCatNoUnderscore = cleanCat.replace(/_/g, ' ');

  // 1. Direct name or substring match
  const direct = teamsDb.find(t => {
    const tn = t.name.trim().toLowerCase();
    return tn === cleanCat || tn === cleanCatNoUnderscore || tn.includes(cleanCatNoUnderscore) || cleanCatNoUnderscore.includes(tn);
  });
  if (direct && direct.name !== 'QR' && direct.name !== 'כללי') return direct;

  // 2. Multilingual semantic keyword groups (Hebrew / English / Russian)
  const keywordGroups: { triggers: string[]; teamMatchers: string[] }[] = [
    {
      triggers: ['חשמל', 'תאורה', 'שקע', 'electr', 'электр', 'свет', 'розетк'],
      teamMatchers: ['חשמל', 'electr', 'אלקטר', 'электр']
    },
    {
      triggers: ['מיזוג', 'מזגן', 'אוורור', 'חימום', 'air', 'ac', 'condit', 'кондиц', 'вентил', 'отопл'],
      teamMatchers: ['מיזוג', 'מזגן', 'air', 'ac', 'condit', 'hvac', 'кондиц']
    },
    {
      triggers: ['בינוי', 'דלת', 'חלון', 'קיר', 'תקרה', 'מיט', 'ריהוט', 'נגר', 'אינסטלצ', 'מים', 'נזיל', 'שירותים', 'renovat', 'build', 'door', 'plumb', 'ремонт', 'двер', 'сантех', 'мебел', 'кроват', 'стен'],
      teamMatchers: ['בינוי', 'שיפוץ', 'אחזק', 'renovat', 'build', 'maint', 'נגר', 'אינסטל', 'ремонт', 'строй', 'сантех']
    },
    {
      triggers: ['ניקיון', 'ניקוי', 'אשפה', 'לכלוך', 'clean', 'уборк', 'клининг', 'чист', 'мусор'],
      teamMatchers: ['ניקיון', 'ניקוי', 'clean', 'משק', 'уборк', 'клининг']
    }
  ];

  for (const group of keywordGroups) {
    if (group.triggers.some(tr => cleanCat.includes(tr) || cleanCatNoUnderscore.includes(tr))) {
      const matched = teamsDb.find(t => {
        const tn = t.name.trim().toLowerCase();
        return group.teamMatchers.some(m => tn.includes(m));
      });
      if (matched) return matched;
    }
  }

  return direct || null;
}

const translationCache = new Map<string, string>();
const inFlightTranslations = new Map<string, Promise<string>>();

async function translateCached(text: string, targetLang: string): Promise<string> {
  if (!text || !text.trim() || !targetLang) return text || '';
  const clean = text.trim();
  // Skip if purely numeric/symbols
  if (/^[0-9\s.,!?:;()\-/"'\[\]#*+]+$/.test(clean)) return clean;
  // Skip if target is Hebrew and text is already purely Hebrew + punctuation/numbers
  if (targetLang === 'he' && /^[\u0590-\u05FF0-9\s.,!?:;()\-/"'\[\]#*+]+$/.test(clean)) return clean;
  // Skip if target is Russian and text is already purely Cyrillic + punctuation/numbers
  if (targetLang === 'ru' && /^[\u0400-\u04FF0-9\s.,!?:;()\-/"'\[\]#*+]+$/.test(clean)) return clean;

  const cacheKey = `${targetLang}:${clean}`;
  const cached = translationCache.get(cacheKey);
  if (cached) return cached;

  const existingPromise = inFlightTranslations.get(cacheKey);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    try {
      const res = await fetch(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(clean)}`,
        { signal: AbortSignal.timeout(2500) }
      );
      const data = await res.json();
      const translated = data?.[0]?.map((item: any) => item[0])?.join('') || clean;
      if (translationCache.size > 4000) translationCache.clear();
      translationCache.set(cacheKey, translated);
      return translated;
    } catch (e) {
      return clean;
    } finally {
      inFlightTranslations.delete(cacheKey);
    }
  })();

  inFlightTranslations.set(cacheKey, promise);
  return promise;
}

async function verifyImageUrlReachable(url: string): Promise<boolean> {
  try {
    const check = await fetch(url, {
      method: 'HEAD',
      signal: AbortSignal.timeout(1200)
    });
    return check.ok;
  } catch {
    return false;
  }
}

async function uploadToImgBB(base64Str: string): Promise<string | null> {
  if (!base64Str) return null;
  if (base64Str.startsWith('http')) return base64Str;
  const b64Data = base64Str.includes(',') ? base64Str.split(',')[1] : base64Str;
  const fallbackDataUri = base64Str.startsWith('data:') ? base64Str : `data:image/jpeg;base64,${b64Data}`;

  const tryImgur = async (): Promise<string> => {
    const imgurForm = new URLSearchParams();
    imgurForm.append('image', b64Data);
    const res = await fetch('https://api.imgur.com/3/image', {
      method: 'POST',
      headers: { 'Authorization': 'Client-ID 546c25a59c58ad7' },
      body: imgurForm,
      signal: AbortSignal.timeout(2500)
    });
    if (!res.ok) throw new Error('Imgur non-ok');
    const result = await res.json();
    const link = result?.data?.link;
    if (link && (await verifyImageUrlReachable(link))) return link;
    throw new Error('Imgur unreachable');
  };

  const tryFreeimage = async (): Promise<string> => {
    const form = new URLSearchParams();
    form.append('key', '6d207e02198a847aa98d0a2a901485a5');
    form.append('action', 'upload');
    form.append('source', b64Data);
    form.append('format', 'json');
    const res = await fetch('https://freeimage.host/api/1/upload', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(2500)
    });
    if (!res.ok) throw new Error('freeimage non-ok');
    const result = await res.json();
    const url = result?.image?.url;
    if (url && (await verifyImageUrlReachable(url))) return url;
    throw new Error('freeimage unreachable');
  };

  try {
    return await Promise.any([tryImgur(), tryFreeimage()]);
  } catch {
    // Guaranteed Fallback: Preserve compressed Data URI directly in DB so photos are NEVER lost
    return fallbackDataUri;
  }
}

async function sendTelegram(text: string, customBotToken?: string | null, customChatId?: string | null) {
  const TELEGRAM_BOT_TOKEN = customBotToken || process.env.TELEGRAM_BOT_TOKEN;
  const TELEGRAM_CHAT_ID = customChatId || process.env.TELEGRAM_CHAT_ID;
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text, parse_mode: 'Markdown' }),
      signal: AbortSignal.timeout(3000)
    });
    // Fallback to plain text if Markdown failed due to unescaped special characters (_, *, [)
    if (!res.ok) {
      await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: text.replace(/[*_`]/g, '') }),
        signal: AbortSignal.timeout(3000)
      });
    }
  } catch (e) {
    console.error('Telegram error:', e);
  }
}

function runInBackground(fn: () => Promise<void>) {
  try {
    after(async () => {
      try {
        await fn();
      } catch (err) {
        console.error('Background task error:', err);
      }
    });
  } catch {
    fn().catch((err) => console.error('Background fallback error:', err));
  }
}

async function sendWorkerPushNotifications(
  tenant: any,
  opts: {
    workerIds?: string[];
    teamIds?: string[];
    room?: string;
    defect?: string;
    isRework?: boolean;
    isQr?: boolean;
    count?: number;
  }
) {
  try {
    const normalizedQr = getNormalizedQrSettings(tenant);
    const subs: any[] = Array.isArray(normalizedQr.workerPushSubscriptions)
      ? normalizedQr.workerPushSubscriptions
      : [];
    if (subs.length === 0) return;

    const targetWorkerSet = new Set((opts.workerIds || []).filter(Boolean));
    const targetTeamSet = new Set((opts.teamIds || []).filter(Boolean));

    const matchingSubs = subs.filter((s: any) => {
      if (!s?.subscription?.endpoint) return false;
      if (targetWorkerSet.size > 0 && s.workerId && targetWorkerSet.has(s.workerId)) return true;
      if (targetWorkerSet.size === 0 && targetTeamSet.size > 0 && s.teamId && targetTeamSet.has(s.teamId)) return true;
      return false;
    });

    if (matchingSubs.length === 0) return;

    const deadEndpoints = new Set<string>();
    const titleDict: Record<string, { new: string; rework: string; qr: string }> = {
      he: {
        new: '🔔 התקבלה משימה חדשה!',
        rework: '🚨 משימה הוחזרה לתיקון ע"י המנהל!',
        qr: '⚡ קריאת QR דחופה מהשטח!'
      },
      ru: {
        new: '🔔 Получена новая задача!',
        rework: '🚨 Задача возвращена на доработку!',
        qr: '⚡ Срочная QR-заявка с места!'
      },
      ar: {
        new: '🔔 تم استلام مهمة جديدة!',
        rework: '🚨 تمت إعادة مهمة للتعديل!',
        qr: '⚡ بلاغ QR عاجل!'
      },
      en: {
        new: '🔔 New Task Assigned!',
        rework: '🚨 Task Returned for Rework!',
        qr: '⚡ Urgent QR Request!'
      }
    };

    await Promise.all(
      matchingSubs.map(async (subRecord: any) => {
        const lang = ['he', 'ru', 'ar', 'en'].includes(subRecord.lang) ? subRecord.lang : 'he';
        const titles = titleDict[lang] || titleDict.he;
        const title = opts.isRework ? titles.rework : (opts.isQr ? titles.qr : titles.new);

        let bodyText = '';
        if (opts.count && opts.count > 1) {
          bodyText = lang === 'ru'
            ? `Назначено задач: ${opts.count}. Откройте приложение!`
            : (lang === 'ar'
              ? `تم تعيين ${opts.count} مهام جديدة`
              : (lang === 'en' ? `${opts.count} new tasks assigned` : `שויכו אליך ${opts.count} משימות חדשות`));
        } else {
          const rawDefect = opts.defect || 'משימת אחזקה';
          const trDefect = lang !== 'he' ? await translateCached(rawDefect, lang) : rawDefect;
          const roomLabel = lang === 'ru' ? 'Комната' : (lang === 'ar' ? 'غرفة' : (lang === 'en' ? 'Room' : 'חדר'));
          bodyText = opts.room ? `${roomLabel}: ${opts.room} — ${trDefect}` : trDefect;
        }

        const workerTargetUrl = subRecord.workerId
          ? `/worker.html?tenantId=${encodeURIComponent(tenant.id)}&workerId=${encodeURIComponent(subRecord.workerId)}`
          : `/worker.html?tenantId=${encodeURIComponent(tenant.id)}`;

        const payload = JSON.stringify({
          title,
          body: bodyText,
          isRework: Boolean(opts.isRework),
          isQr: Boolean(opts.isQr),
          url: workerTargetUrl,
          tag: `hcl-task-${Date.now()}`
        });

        try {
          await webpush.sendNotification(subRecord.subscription, payload, {
            TTL: 86400,
            urgency: 'high',
            timeout: 3500
          });
        } catch (pushErr: any) {
          if (pushErr?.statusCode === 404 || pushErr?.statusCode === 410) {
            deadEndpoints.add(subRecord.subscription.endpoint);
          }
        }
      })
    );

    if (deadEndpoints.size > 0) {
      await updateTenantQrSettingsAtomic(tenant.id, (rawQr, freshNorm) => ({
        ...rawQr,
        ...freshNorm,
        workerPushSubscriptions: (freshNorm.workerPushSubscriptions || []).filter(
          (s: any) => !deadEndpoints.has(s?.subscription?.endpoint)
        )
      }));
    }
  } catch (e) {
    console.error('sendWorkerPushNotifications error:', e);
  }
}

export async function GET(request: Request, props: { params: Promise<{ tenantId: string }> }) {
  const params = await props.params;
  const { searchParams } = new URL(request.url);
  const action = searchParams.get('action');
  const tenantId = params.tenantId;

  if (!tenantId) {
    return NextResponse.json({ error: 'Tenant ID required' }, { status: 400 });
  }

  // Ensure tenant exists
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found or inactive' }, { status: 404 });
  }
  
  if (!['ACTIVE', 'FREE', 'TRIAL', 'UNPAID'].includes(tenant.status)) {
    return NextResponse.json({ error: `Tenant is ${tenant.status}` }, { status: 403 });
  }

  if (action === 'getSettings') {
    const isAdminCaller = await verifyAdminAuth(request, tenantId);
    const [workersDb, teamsDb, areas, departmentsDb] = await Promise.all([
      prisma.user.findMany({ where: { tenantId, role: 'WORKER' } }),
      prisma.team.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' } }),
      prisma.area.findMany({
        where: { tenantId },
        include: { systems: { include: { autoAssignTeam: true } } }
      }),
      prisma.department.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' } })
    ]);

    const normalizedQr = getNormalizedQrSettings(tenant);
    const dutySet = new Set<string>(normalizedQr.qrDutyWorkerIds || []);

    const workers = workersDb.map(w => ({
      id: w.id,
      name: w.name,
      teamId: w.teamId,
      isQrDuty: dutySet.has(w.id)
    }));
    const teams = teamsDb.map(t => t.name);
    const teamsData = teamsDb.map(t => ({ id: t.id, name: t.name }));
    const departments = Array.from(
      new Set(departmentsDb.map(d => d.name).filter(n => n && n !== 'QR' && n !== 'כללי'))
    );
    
    const categories: Record<string, string[]> = {};
    const systemTeams: Record<string, string> = {};

    for (const area of areas) {
      categories[area.name] = area.systems.map(s => s.name);
      for (const sys of area.systems) {
        if (sys.autoAssignTeam) {
          systemTeams[sys.name] = sys.autoAssignTeam.name;
        }
      }
    }

    // Public callers (report.html / inspector.html) only receive non-sensitive configuration
    if (!isAdminCaller) {
      return NextResponse.json({
        tenantName: tenant.name,
        tenantStatus: tenant.status,
        categories,
        departments,
        teams,
        teamsData,
        systemTeams,
        qrSettings: {
          mode: normalizedQr.mode,
          start: normalizedQr.start,
          end: normalizedQr.end,
          requireInspectorPin: normalizedQr.requireInspectorPin
        }
      });
    }

    const globalConfig = await getGlobalConfig();

    let subscriptionEndsAt = tenant.subscriptionEndsAt;
    if (!subscriptionEndsAt) {
      const created = tenant.createdAt ? new Date(tenant.createdAt) : new Date();
      const days = tenant.status === 'TRIAL' ? 14 : 30;
      const defaultEndsAt = new Date(created.getTime() + days * 24 * 60 * 60 * 1000);
      subscriptionEndsAt = defaultEndsAt;
      try {
        await prisma.tenant.update({
          where: { id: tenant.id },
          data: { subscriptionEndsAt: defaultEndsAt }
        });
      } catch (e) {}
    }

    return NextResponse.json({ 
      workers, categories, departments, teams, teamsData, systemTeams,
      qrSettings: normalizedQr,
      maxInspectors: tenant.status === 'FREE' ? 999 : (tenant.maxInspectors || 1),
      tenantName: tenant.name, 
      tenantStatus: tenant.status,
      plan: tenant.plan || 'BASIC',
      price: tenant.price || 0,
      subscriptionEndsAt: subscriptionEndsAt,
      plans: globalConfig.plans,
      paymentConfig: {
        provider: globalConfig.paymentConfig?.provider || 'CARDCOM',
        isLive: !!globalConfig.paymentConfig?.isLive
      },
      telegramChatId: tenant.telegramChatId || "",
      telegramBotToken: tenant.telegramBotToken || "",
      whatsappInstance: tenant.whatsappInstance || "",
      whatsappToken: tenant.whatsappToken || ""
    });
  }

  if (action === 'getOpenTasks') {
    // Ultra-fast ETag check avoids full query + payload serialization when nothing changed
    const openAgg = await prisma.task.aggregate({
      where: {
        tenantId,
        status: { in: ['NEW', 'IN_PROGRESS', 'COMPLETED'] }
      },
      _count: { _all: true },
      _max: { updatedAt: true }
    });
    const etag = `"open-${openAgg._count._all}-${openAgg._max.updatedAt ? openAgg._max.updatedAt.getTime() : 0}"`;
    if (request.headers.get('if-none-match') === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        }
      });
    }

    const tasksDb = await prisma.task.findMany({
      where: { 
        tenantId,
        status: { in: ['NEW', 'IN_PROGRESS', 'COMPLETED'] }
      },
      include: {
        department: true,
        system: true,
        team: true,
        worker: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const tasks = tasksDb.map(t => {
      const isQr = Boolean(
        t.team?.name === 'QR' ||
        t.department?.name === 'QR' ||
        t.inspectorName?.includes('(QR)') ||
        t.inspectorName?.includes('צוות') ||
        t.customDefectName?.includes('דיווח') ||
        t.customDefectName?.includes('תקלה חדשה') ||
        t.room?.includes(' / ')
      );

      let resolvedDept = t.department?.name || 'כללי';
      let resolvedRoom = t.room;
      if (resolvedDept === 'QR' && t.room && t.room.includes(' / ')) {
        const parts = t.room.split(' / ');
        resolvedDept = parts[0];
        resolvedRoom = parts.slice(1).join(' / ') || parts[0];
      }

      return {
        id: t.id,
        isQr,
        sheet: t.team?.name || (isQr ? 'QR' : 'כללי'),
        dept: resolvedDept,
        department: resolvedDept,
        room: resolvedRoom,
        system: t.system?.name || t.customDefectName || 'אחר',
        defect: t.system?.name || t.customDefectName || 'אחר',
        action: t.actionType === 'REPAIR' ? 'Ремонт' : (t.actionType === 'REPLACE' ? 'Замена' : ''),
        inspector: t.inspectorName || 'מנהל',
        notes: t.notes || '',
        comment: t.notes || '',
        photo: t.photoUrl || '',
        afterPhoto: t.afterPhotoUrl || '',
        isSentToApp: t.isSentToApp || false,
        status: t.status === 'COMPLETED' ? 'הושלם' : (t.status === 'IN_PROGRESS' ? 'בעבודה' : (t.status === 'CLOSED' ? 'סגור' : 'פתוח')),
        worker: t.worker?.name || '',
        team: t.team?.name || '',
        timestamp: t.createdAt.getTime(),
        dateStr: formatIsraelDateStr(t.createdAt),
      };
    });

    const filteredTasks = tasks.filter(t => !t.defect.includes('הכל תקין'));
    return NextResponse.json(
      { tasks: filteredTasks },
      {
        headers: {
          ETag: etag,
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        }
      }
    );
  }

  if (action === 'getReports') {
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const filters: any = {
      tenantId,
      status: { in: ['COMPLETED', 'CLOSED'] }
    };

    if (startDate && endDate) {
      let start = new Date(startDate);
      let end = new Date(endDate);
      
      if (start > end) {
        const temp = start;
        start = end;
        end = temp;
      }
      
      end.setHours(23, 59, 59, 999);
      filters.createdAt = {
        gte: start,
        lte: end
      };
    }

    const tasksDb = await prisma.task.findMany({
      where: filters,
      include: {
        department: true,
        system: true,
        team: true,
        worker: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const tasks = tasksDb.map(t => {
      const isQr = t.customDefectName?.includes('דיווח מהמחלקה') || t.customDefectName?.includes('תקלה חדשה') || t.inspectorName?.includes('צוות');
      return {
        id: t.id,
        sheet: t.team?.name || (isQr ? 'QR' : 'כללי'),
        dept: t.department?.name || 'כללי',
        department: t.department?.name || 'כללי',
        room: t.room,
        system: t.system?.name || t.customDefectName || 'אחר',
        defect: t.system?.name || t.customDefectName || 'אחר',
        action: t.actionType === 'REPAIR' ? 'Ремонт' : (t.actionType === 'REPLACE' ? 'Замена' : ''),
        inspector: t.inspectorName || 'מנהל',
        notes: t.notes || '',
        comment: t.notes || '',
        photo: t.photoUrl || '',
        afterPhoto: t.afterPhotoUrl || '',
        status: t.status === 'NEW' ? 'פתוח' : (t.status === 'IN_PROGRESS' ? 'בעבודה' : 'הושלם'),
        worker: t.worker?.name || '',
        team: t.team?.name || '',
        timestamp: t.createdAt.getTime(),
        dateStr: formatIsraelDateStr(t.createdAt),
      };
    });

    const filteredTasks = tasks.filter(t => !t.defect.includes('הכל תקין'));
    return NextResponse.json({ tasks: filteredTasks });
  }

  if (action === 'GET_ALL_TASKS') {
    const tasksDb = await prisma.task.findMany({
      where: { tenantId },
      include: {
        department: true,
        system: true,
        team: true,
        worker: true
      },
      orderBy: { createdAt: 'desc' }
    });
    
    const tasks = tasksDb.map(t => {
      const isQr = Boolean(
        t.team?.name === 'QR' ||
        t.department?.name === 'QR' ||
        t.inspectorName?.includes('(QR)') ||
        t.inspectorName?.includes('צוות') ||
        t.customDefectName?.includes('דיווח') ||
        t.customDefectName?.includes('תקלה חדשה') ||
        t.room?.includes(' / ')
      );

      let resolvedDept = t.department?.name || 'כללי';
      let resolvedRoom = t.room;
      if (resolvedDept === 'QR' && t.room && t.room.includes(' / ')) {
        const parts = t.room.split(' / ');
        resolvedDept = parts[0];
        resolvedRoom = parts.slice(1).join(' / ') || parts[0];
      }

      return {
        id: t.id,
        isQr,
        sheet: t.team?.name || (isQr ? 'QR' : 'כללי'),
        dept: resolvedDept,
        department: resolvedDept,
        room: resolvedRoom,
        system: t.system?.name || t.customDefectName || 'אחר',
        defect: t.system?.name || t.customDefectName || 'אחר',
        inspector: t.inspectorName || 'מנהל',
        comment: t.notes || '',
        status: t.status === 'NEW' ? 'פתוח' : (t.status === 'IN_PROGRESS' ? 'בעבודה' : (t.status === 'CLOSED' ? 'סגור' : 'הושלם')),
        worker: t.worker?.name || '',
        team: t.team?.name || '',
        timestamp: t.createdAt.getTime(),
        dateStr: formatIsraelDateStr(t.createdAt),
      };
    });
    return NextResponse.json({ tasks });
  }


  if (action === 'getMonthlyStats') {
    const start = new Date();
    start.setDate(1);
    start.setHours(0, 0, 0, 0);

    const end = new Date(start.getTime());
    end.setMonth(end.getMonth() + 1);
    end.setDate(0);
    end.setHours(23, 59, 59, 999);

    const tasksDb = await prisma.task.findMany({
      where: {
        tenantId,
        status: { in: ['COMPLETED', 'CLOSED'] },
        createdAt: { gte: start, lte: end },
        OR: [
          { customDefectName: null },
          { customDefectName: { not: 'הכל תקין (אין דיווחי תקלות)' } }
        ]
      },
      include: {
        team: true,
        worker: true
      }
    });

    const teamsMap: Record<string, number> = {};
    const workersMap: Record<string, number> = {};

    tasksDb.forEach(t => {
      if (t.team?.name) {
        teamsMap[t.team.name] = (teamsMap[t.team.name] || 0) + 1;
      }
      if (t.worker?.name) {
        workersMap[t.worker.name] = (workersMap[t.worker.name] || 0) + 1;
      }
    });

    const teamsStats = Object.entries(teamsMap).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    const workersStats = Object.entries(workersMap).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);

    return NextResponse.json({ teamsStats, workersStats });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

export async function POST(request: Request, props: { params: Promise<{ tenantId: string }> }) {
  try {
    const params = await props.params;
    const tenantId = params.tenantId;
    const body = await request.json();
    const { action } = body;

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || !['ACTIVE', 'FREE', 'TRIAL', 'UNPAID'].includes(tenant.status)) {
      return NextResponse.json({ error: 'Invalid tenant' }, { status: 403 });
    }

    const normalizedQr = getNormalizedQrSettings(tenant);

    // Security Gate: Require Admin JWT for all administrative POST actions
    const PUBLIC_OR_FIELD_ACTIONS = new Set([
      'ADD_PERSONNEL_TASK',
      'GET_WORKER_TASKS',
      'WORKER_ACCEPT_TASK',
      'WORKER_MARK_COMPLETED',
      'SAVE_WORKER_PUSH_SUBSCRIPTION',
      'VERIFY_INSPECTOR',
      'FINISH_DEPT',
      'REQUEST_SALES_CONTACT'
    ]);
    const isInspectorRoomCheck = Boolean(body.items && Array.isArray(body.items) && !action);

    if (!isInspectorRoomCheck && (!action || !PUBLIC_OR_FIELD_ACTIONS.has(action))) {
      const isAdmin = await verifyAdminAuth(request, tenantId);
      if (!isAdmin) {
        return NextResponse.json({ error: 'Unauthorized. Admin authentication required.' }, { status: 401 });
      }
    }

    // Inspector PWA Authorization & Device Limit Check
    const verifyInspectorDeviceAndPin = async (pinInput?: string, deviceId?: string, inspectorName?: string) => {
      if (!normalizedQr.requireInspectorPin) {
        return { ok: true };
      }
      const raw = (tenant?.qrSettings && typeof tenant.qrSettings === 'object') ? (tenant.qrSettings as any) : {};
      const cleanPin = String(pinInput || '').trim();
      const currentPin = String(normalizedQr.inspectorPin).trim();
      const derivedPin = deriveDefaultInspectorPin(tenant?.id || '');
      const rawPin = raw.inspectorPin ? String(raw.inspectorPin).trim() : '';

      const pinValid = Boolean(
        cleanPin && (
          cleanPin === currentPin ||
          (!rawPin && (cleanPin === '2580' || cleanPin === derivedPin))
        )
      );

      if (!pinValid) {
        return {
          ok: false,
          code: 'INVALID_INSPECTOR_PIN',
          message: rawPin
            ? 'קוד גישה (PIN) למפקח שגוי. פנה למנהל או סרוק קוד QR מעודכן מפאנל הניהול.'
            : 'קוד גישה (PIN) למפקח שגוי. קוד ברירת המחדל הוא 2580, או שניתן לסרוק QR מפאנל הניהול.'
        };
      }

      if (deviceId) {
        // Fast warm-path: if device is already registered with fresh lastSeen and unchanged name, skip DB write completely
        const cachedDevices: any[] = Array.isArray(normalizedQr.inspectorDevices) ? normalizedQr.inspectorDevices : [];
        const cachedDevice = cachedDevices.find((d: any) => d.deviceId === deviceId);
        if (cachedDevice) {
          const prevLastSeen = cachedDevice.lastSeen ? new Date(cachedDevice.lastSeen).getTime() : 0;
          const prevName = cachedDevice.inspectorName || '';
          const nextName = inspectorName || prevName || 'מפקח';
          if (Date.now() - prevLastSeen <= 10 * 60 * 1000 && nextName === prevName) {
            return { ok: true };
          }
        }

        // Row-locked atomic transaction prevents concurrent device registration race conditions
        const txResult = await prisma.$transaction(async (tx) => {
          const rows = await tx.$queryRaw<Array<{ id: string; status: string; maxInspectors: number; qrSettings: any }>>`
            SELECT "id", "status", "maxInspectors", "qrSettings"
            FROM "Tenant"
            WHERE "id" = ${tenantId}
            FOR UPDATE
          `;
          const freshTenant = rows[0];
          if (!freshTenant) {
            return { ok: false, code: 'TENANT_NOT_FOUND', message: 'Tenant not found' };
          }
          const freshQr = getNormalizedQrSettings(freshTenant);
          const maxAllowed = freshTenant.status === 'FREE' ? 999 : (freshTenant.maxInspectors || 1);
          const devices: any[] = Array.isArray(freshQr.inspectorDevices) ? [...freshQr.inspectorDevices] : [];
          const idx = devices.findIndex((d: any) => d.deviceId === deviceId);

          if (idx >= 0) {
            devices[idx] = {
              ...devices[idx],
              inspectorName: inspectorName || devices[idx].inspectorName || 'מפקח',
              lastSeen: new Date().toISOString()
            };
          } else {
            if (devices.length >= maxAllowed) {
              return {
                ok: false,
                code: 'MAX_INSPECTORS_LIMIT',
                message: `הגעת למגבלת המפקחים בחבילה שלך (${maxAllowed}). מנהל המערכת יכול לאפס מכשירים בחלון "Inspektor QR".`
              };
            }
            devices.push({
              deviceId,
              inspectorName: inspectorName || 'מפקח',
              addedAt: new Date().toISOString(),
              lastSeen: new Date().toISOString()
            });
          }

          await tx.tenant.update({
            where: { id: tenantId },
            data: {
              qrSettings: {
                ...freshQr,
                inspectorDevices: devices
              } as any
            }
          });
          return { ok: true };
        });

        if (!txResult.ok) {
          return txResult;
        }
      }

      return { ok: true };
    };

    if (action === 'VERIFY_INSPECTOR') {
      const { inspectorPin, deviceId, inspectorName } = body;
      const check = await verifyInspectorDeviceAndPin(inspectorPin, deviceId, inspectorName);
      if (!check.ok) {
        return NextResponse.json({ status: 'error', error: check.code, message: check.message }, { status: 403 });
      }
      return NextResponse.json({ status: 'success', tenantName: tenant.name });
    }

    if (action === 'RESET_INSPECTOR_DEVICES') {
      await updateTenantQrSettingsAtomic(tenantId, (rawQr, freshNorm) => ({
        ...rawQr,
        ...freshNorm,
        inspectorDevices: []
      }));
      return NextResponse.json({ status: 'success', inspectorDevices: [] });
    }

  // Handle Inspector Room Defects (has items array, might not have explicit action)
  if (body.items && Array.isArray(body.items)) {
    const authCheck = await verifyInspectorDeviceAndPin(body.inspectorPin, body.deviceId, body.inspector);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.code, message: authCheck.message }, { status: 403 });
    }

    if (tenant.status === 'TRIAL') {
      const taskCount = await prisma.task.count({ where: { tenantId } });
      if (taskCount >= 5) {
        return NextResponse.json({ error: 'TRIAL_LIMIT', message: 'Достигнут лимит в 5 проверок для TRIAL версии.' }, { status: 403 });
      }
    }

    const { inspector, department, room, items } = body;
    
    // Atomically find or create Department without creating race-condition duplicates
    const dept = await findOrCreateDepartmentAtomic(tenantId, department || 'כללי');

    if (items.length === 0) {
      // Create a dummy task for "All Good" so the dot appears in the calendar
      await prisma.task.create({
        data: {
          tenantId,
          departmentId: dept.id,
          systemId: null,
          customDefectName: 'הכל תקין (אין דיווחי תקלות)',
          room: String(room),
          actionType: 'REPAIR',
          status: 'COMPLETED', // Closed automatically so it doesn't appear in Open Tasks
          notes: '',
          photoUrl: null,
          inspectorName: inspector,
          teamId: null // No specific team
        }
      });
    } else {
      // Pre-fetch tenant systems and atomically ensure default 'כללי' team exists
      const [tenantSystems, defTeam] = await Promise.all([
        prisma.system.findMany({ where: { tenantId } }),
        prisma.team.upsert({
          where: { tenantId_name: { tenantId, name: 'כללי' } },
          update: {},
          create: { tenantId, name: 'כללי' }
        })
      ]);
      const sysByName = new Map(tenantSystems.map(s => [s.name, s]));

      // Upload all photos in parallel first, then insert all room defects in one batched createMany
      const uploadedPhotos = await Promise.all(
        items.map((item: any) => item.photoBase64 ? uploadToImgBB(item.photoBase64) : Promise.resolve(null))
      );

      await prisma.task.createMany({
        data: items.map((item: any, idx: number) => {
          const { name, score, comment } = item;
          const sys = sysByName.get(name) || null;
          const teamId = sys?.autoAssignTeamId || defTeam?.id || null;
          return {
            tenantId,
            departmentId: dept.id,
            systemId: sys ? sys.id : null,
            customDefectName: sys ? null : name,
            room: String(room),
            actionType: score == 1 ? 'REPLACE' : 'REPAIR',
            status: 'NEW',
            notes: comment || '',
            photoUrl: uploadedPhotos[idx] || null,
            inspectorName: inspector,
            teamId: teamId
          };
        })
      });
    }

    return NextResponse.json({ status: 'success' });
  }

  if (action === 'ADD_PERSONNEL_TASK') {
    const rl = checkRateLimit(`qr:${getClientIp(request)}:${tenantId}`, 30, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'RATE_LIMITED', message: `נא להמתין ${rl.retryAfterSec} שניות לפני שליחת פנייה נוספת.` },
        { status: 429 }
      );
    }

    if (tenant.status === 'TRIAL') {
      const taskCount = await prisma.task.count({ where: { tenantId } });
      if (taskCount >= 5) {
        return NextResponse.json({ error: 'TRIAL_LIMIT', message: 'Достигнут лимит в 5 проверок для TRIAL версии.' }, { status: 403 });
      }
    }
    const { reporterName, department, room, sheetName, defect, comment, photoBase64, language } = body;
    const realDeptName = (department && department !== "Unknown" && department !== "לא ידוע") ? department : "כללי";
    const sysName = defect || sheetName || 'אחר';

    // Run translation, image upload, atomic dept lookup, and DB lookups in parallel
    const [translatedComment, finalPhotoUrl, dept, sys, existingTeamsDb, workersDb] = await Promise.all([
      comment ? translateCached(comment, 'he') : Promise.resolve(''),
      photoBase64 ? uploadToImgBB(photoBase64) : Promise.resolve(null),
      findOrCreateDepartmentAtomic(tenantId, realDeptName),
      prisma.system.findFirst({ where: { tenantId, name: sysName } }),
      prisma.team.findMany({ where: { tenantId } }),
      prisma.user.findMany({ where: { tenantId, role: 'WORKER' } })
    ]);
    
    let teamsDb = existingTeamsDb;
    let qrTeam = teamsDb.find(t => t.name === 'QR') || null;
    if (!qrTeam) {
      qrTeam = await prisma.team.upsert({
        where: { tenantId_name: { tenantId, name: 'QR' } },
        update: {},
        create: { tenantId, name: 'QR' }
      });
      teamsDb = [...teamsDb, qrTeam];
    }

    // Resolve target brigade & automatic QR duty worker assignment
    const matchedBrigade = sys?.autoAssignTeamId
      ? teamsDb.find(t => t.id === sys.autoAssignTeamId)
      : matchTeamByQrCategory(sheetName || sysName, teamsDb);

    let assignedWorker: { id: string; name: string; teamId: string | null } | null = null;
    const dutyIds = new Set<string>(normalizedQr.qrDutyWorkerIds || []);
    const dutyWorkers = workersDb.filter(w => dutyIds.has(w.id));

    if (normalizedQr.autoAssignQrToWorker && dutyWorkers.length > 0) {
      // 1. Check if there is a designated QR duty worker in the matched brigade
      if (matchedBrigade) {
        assignedWorker = dutyWorkers.find(w => w.teamId === matchedBrigade.id) || null;
      }
      // 2. Fallback: Check if there is a designated QR duty worker in the 'QR' or 'כללי' brigade
      if (!assignedWorker) {
        const generalTeamIds = new Set(
          teamsDb.filter(t => t.name === 'QR' || t.name === 'כללי').map(t => t.id)
        );
        assignedWorker = dutyWorkers.find(w => w.teamId && generalTeamIds.has(w.teamId)) || null;
      }
      // 3. Fallback: If the organization designated a single QR duty worker overall, route to them
      if (!assignedWorker && dutyWorkers.length === 1) {
        assignedWorker = dutyWorkers[0];
      }
    }

    const finalTeamId = assignedWorker?.teamId || matchedBrigade?.id || qrTeam.id;

    await prisma.task.create({
      data: {
        tenantId,
        departmentId: dept.id,
        systemId: sys ? sys.id : null,
        customDefectName: sys ? null : sysName,
        room: String(room || "כללי"),
        actionType: 'REPAIR', 
        status: assignedWorker ? 'IN_PROGRESS' : 'NEW',
        workerId: assignedWorker ? assignedWorker.id : null,
        isSentToApp: Boolean(assignedWorker),
        notes: translatedComment,
        photoUrl: finalPhotoUrl || null,
        inspectorName: reporterName ? `צוות (QR): ${reporterName}` : 'צוות (QR): דיווח מהשטח',
        teamId: finalTeamId
      }
    });

    let message = "🚨 *דווח על תקלה חדשה מהשטח (QR)!*\n\n";
    if (reporterName) message += `👤 *מדווח:* ${reporterName}\n`;
    message += `🏢 *מחלקה:* ${department || "לא הוגדרה מחלקה"}\n`;
    message += `🚪 *חדר/מיקום:* ${room || "-"}\n`;
    message += `📋 *סיווג:* ${sheetName || "כללי"}\n`;
    if (assignedWorker) {
      message += `⚡ *נותב אוטומטית לעובד אחראי:* ${assignedWorker.name} (WorkerApp)\n`;
    }
    message += `💬 *הערות:* ${translatedComment || "-"}\n`;
    if (finalPhotoUrl) message += `\n 📷 [תמונה מצורפת](<${finalPhotoUrl}>)`;
    runInBackground(async () => {
      await Promise.allSettled([
        sendTelegram(message, tenant.telegramBotToken, tenant.telegramChatId),
        assignedWorker
          ? sendWorkerPushNotifications(tenant, {
              workerIds: [assignedWorker.id],
              room: String(room || 'כללי'),
              defect: sysName,
              isQr: true
            })
          : Promise.resolve()
      ]);
    });

    return NextResponse.json({ status: 'success', assignedWorker: assignedWorker?.name || null });
  }

    if (action === 'DELETE_TASK') {
      const { taskId } = body;
      if (!taskId) return NextResponse.json({ error: 'Missing taskId' }, { status: 400 });
      
      // Verify task belongs to tenant
      const task = await prisma.task.findUnique({ where: { id: taskId } });
      if (!task || task.tenantId !== tenantId) {
        return NextResponse.json({ error: 'Task not found' }, { status: 404 });
      }
      
      await prisma.task.delete({ where: { id: taskId } });
      return NextResponse.json({ status: 'success' });
    }

    if (action === 'CLEANUP_TASKS') {
      const { days } = body;
      if (typeof days !== 'number' || days < 1) return NextResponse.json({ error: 'Invalid days parameter' }, { status: 400 });
      
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - days);
      
      const result = await prisma.task.deleteMany({
        where: {
          tenantId: tenantId,
          status: 'CLOSED',
          updatedAt: {
            lt: cutoffDate
          }
        }
      });
      
      return NextResponse.json({ status: 'success', deletedCount: result.count });
    }

    if (action === 'DELETE_DEPARTMENT') {
      const { departmentName } = body;
      if (!departmentName || typeof departmentName !== 'string') {
        return NextResponse.json({ error: 'Missing departmentName' }, { status: 400 });
      }
      const cleanName = departmentName.trim();
      const savedQr = await updateTenantQrSettingsAtomic(tenantId, (rawQr, freshNorm) => {
        const nextHidden = Array.from(new Set([...(freshNorm.hiddenQrDepartments || []), cleanName]));
        return {
          ...rawQr,
          ...freshNorm,
          hiddenQrDepartments: nextHidden
        };
      });

      // Only remove completely orphaned Department rows (0 tasks) — never detach tasks or wipe calendar filter
      const deleted = await prisma.department.deleteMany({
        where: { tenantId, name: cleanName, tasks: { none: {} } }
      });

      return NextResponse.json({
        status: 'success',
        deletedCount: deleted.count,
        qrSettings: getNormalizedQrSettings({ id: tenantId, qrSettings: savedQr })
      });
    }

    if (action === 'CLEAR_DEPARTMENTS') {
      const extraNames: string[] = Array.isArray(body.departmentNames)
        ? body.departmentNames.filter((n: any) => typeof n === 'string' && n.trim()).map((n: string) => n.trim())
        : [];
      const existingDepts = await prisma.department.findMany({
        where: { tenantId },
        select: { name: true }
      });
      const savedQr = await updateTenantQrSettingsAtomic(tenantId, (rawQr, freshNorm) => {
        const nextHidden = Array.from(
          new Set([
            ...(freshNorm.hiddenQrDepartments || []),
            ...existingDepts.map(d => d.name.trim()).filter(Boolean),
            ...extraNames
          ])
        );
        return {
          ...rawQr,
          ...freshNorm,
          hiddenQrDepartments: nextHidden
        };
      });

      // Only remove completely orphaned Department rows (0 tasks) — never detach tasks or wipe calendar filter
      const deleted = await prisma.department.deleteMany({
        where: { tenantId, tasks: { none: {} } }
      });

      return NextResponse.json({
        status: 'success',
        deletedCount: deleted.count,
        qrSettings: getNormalizedQrSettings({ id: tenantId, qrSettings: savedQr })
      });
    }

    if (action === 'CLOSE_OVERDUE_TASKS') {
      const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
      const closed = await prisma.task.updateMany({
        where: {
          tenantId,
          status: 'IN_PROGRESS',
          createdAt: { lt: fortyEightHoursAgo }
        },
        data: {
          status: 'CLOSED',
          lastWarnedAt: new Date(),
          updatedAt: new Date(),
          photoUrl: null,
          afterPhotoUrl: null
        }
      });
      // Also silence any ghost "הכל תקין" tasks in NEW/IN_PROGRESS
      await prisma.task.updateMany({
        where: {
          tenantId,
          status: { in: ['NEW', 'IN_PROGRESS'] },
          customDefectName: { contains: 'הכל תקין' }
        },
        data: {
          status: 'COMPLETED',
          lastWarnedAt: new Date(),
          updatedAt: new Date()
        }
      });
      return NextResponse.json({ status: 'success', closedCount: closed.count });
    }

  if (action === 'FINISH_DEPT') {
    const authCheck = await verifyInspectorDeviceAndPin(body.inspectorPin, body.deviceId, body.inspector);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.code, message: authCheck.message }, { status: 403 });
    }
    const { reportText } = body;
    if (reportText) {
      runInBackground(async () => {
        await sendTelegram(reportText, tenant.telegramBotToken, tenant.telegramChatId);
      });
    }
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'SAVE_TEAMS') {
    const teams = body.teams || [];
    
    if (tenant.status === 'TRIAL' && teams.length > 2) {
      return NextResponse.json({ error: 'TRIAL_LIMIT', message: 'У вас тестовая версия (TRIAL). Доступно только 2 бригады.' }, { status: 403 });
    }
    
    // Fetch all current teams
    const currentTeams = await prisma.team.findMany({ where: { tenantId } });
    
    for (const ct of currentTeams) {
      if (!teams.includes(ct.name) && ct.name !== 'QR') {
        // Unlink tasks
        await prisma.task.updateMany({ where: { teamId: ct.id }, data: { teamId: null } });
        // Unlink systems
        await prisma.system.updateMany({ where: { autoAssignTeamId: ct.id }, data: { autoAssignTeamId: null } });
        // Delete team
        await prisma.team.delete({ where: { id: ct.id } });
      }
    }

    const baseTime = Date.now();
    for (let i = 0; i < teams.length; i++) {
      const tName = teams[i];
      const ext = await prisma.team.findFirst({ where: { tenantId, name: tName } });
      const sequentialTime = new Date(baseTime + i * 1000);
      if (!ext) {
        await prisma.team.create({ data: { tenantId, name: tName, createdAt: sequentialTime } });
      } else {
        await prisma.team.update({ where: { id: ext.id }, data: { createdAt: sequentialTime } });
      }
    }
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'SAVE_WORKERS') {
    const workersList: { id?: string, name: string, teamId?: string | null, isQrDuty?: boolean }[] = body.workers || [];
    const autoAssignQrToWorker = body.autoAssignQrToWorker;
    
    if (tenant.status === 'TRIAL' && workersList.length > 1) {
      return NextResponse.json({ error: 'TRIAL_LIMIT', message: 'У вас тестовая версия (TRIAL). Доступен только 1 сотрудник.' }, { status: 403 });
    }
    
    // Find existing workers
    const currentWorkers = await prisma.user.findMany({ where: { tenantId, role: 'WORKER' }});
    const prevWorkerById = new Map(currentWorkers.map(w => [w.id, w]));
    
    // Keep a set of IDs/Names we are keeping
    const keepingIds = new Set(workersList.filter(w => w.id).map(w => w.id));
    const keepingNames = new Set(workersList.map(w => w.name)); // fallback for ones without ID

    // For any current worker not in the new list, remove tasks assignment and delete
    for (const cw of currentWorkers) {
      if (!keepingIds.has(cw.id) && !keepingNames.has(cw.name)) {
        await prisma.task.updateMany({ where: { workerId: cw.id }, data: { workerId: null, updatedAt: new Date() } });
        await prisma.user.delete({ where: { id: cw.id } });
      }
    }

    const savedDutyWorkerIds: string[] = [];
    const savedDutyByTeam: Record<string, string> = {};

    // Upsert the remaining workers
    for (const wData of workersList) {
      let savedWorkerId = wData.id || '';
      const resolvedTeamId = wData.teamId || null;

      if (wData.id) {
        // Update existing
        const prev = prevWorkerById.get(wData.id);
        const updated = await prisma.user.update({
          where: { id: wData.id },
          data: { name: wData.name, teamId: resolvedTeamId }
        });
        savedWorkerId = updated.id;
        if (prev && prev.name !== wData.name) {
          await prisma.task.updateMany({
            where: { tenantId, workerId: updated.id, status: { in: ['NEW', 'IN_PROGRESS', 'COMPLETED'] } },
            data: { updatedAt: new Date() }
          });
        }
      } else {
        // Find by name just in case
        const ext = await prisma.user.findFirst({ where: { tenantId, name: wData.name, role: 'WORKER' }});
        if (ext) {
          const updated = await prisma.user.update({
            where: { id: ext.id },
            data: { teamId: resolvedTeamId }
          });
          savedWorkerId = updated.id;
        } else {
          // Create new
          const created = await prisma.user.create({
            data: { tenantId, name: wData.name, role: 'WORKER', teamId: resolvedTeamId }
          });
          savedWorkerId = created.id;
        }
      }

      if (wData.isQrDuty && savedWorkerId) {
        savedDutyWorkerIds.push(savedWorkerId);
        if (resolvedTeamId) {
          savedDutyByTeam[resolvedTeamId] = savedWorkerId;
        }
      }
    }

    // Persist QR duty workers & auto-assign toggle inside tenant.qrSettings atomically
    const updatedQrSettings = await updateTenantQrSettingsAtomic(tenantId, (rawQr, freshNorm) => ({
      ...rawQr,
      ...freshNorm,
      qrDutyWorkerIds: savedDutyWorkerIds,
      dutyWorkersByTeam: savedDutyByTeam,
      ...(autoAssignQrToWorker !== undefined ? { autoAssignQrToWorker: Boolean(autoAssignQrToWorker) } : {})
    }));
    
    return NextResponse.json({
      status: 'success',
      qrSettings: getNormalizedQrSettings({ id: tenantId, qrSettings: updatedQrSettings })
    });
  }

  if (action === 'SAVE_CATEGORIES') {
    const categories: Record<string, string[]> = body.categories || {};
    const systemTeams: Record<string, string> = body.systemTeams || {};

    if (tenant.status === 'TRIAL' && Object.keys(categories).length > 1) {
      return NextResponse.json({ error: 'TRIAL_LIMIT', message: 'У вас тестовая версия (TRIAL). Доступен только 1 отдел.' }, { status: 403 });
    }

    // First, sync Areas (Categories) and Systems
    const activeAreaNames = Object.keys(categories);
    const currentAreas = await prisma.area.findMany({ where: { tenantId }, include: { systems: true } });
    
    for (const ca of currentAreas) {
      if (!activeAreaNames.includes(ca.name)) {
        // Delete systems of this area first
        for (const sys of ca.systems) {
          await prisma.task.updateMany({ where: { systemId: sys.id }, data: { systemId: null } });
          await prisma.system.delete({ where: { id: sys.id } });
        }
        await prisma.task.updateMany({ where: { areaId: ca.id }, data: { areaId: null } });
        await prisma.area.delete({ where: { id: ca.id } });
      } else {
        // Area exists, check its systems
        const activeSystemNames = categories[ca.name] || [];
        for (const sys of ca.systems) {
          if (!activeSystemNames.includes(sys.name)) {
            await prisma.task.updateMany({ where: { systemId: sys.id }, data: { systemId: null } });
            await prisma.system.delete({ where: { id: sys.id } });
          }
        }
      }
    }

    // Now insert/update what's passed
    for (const [areaName, systems] of Object.entries(categories)) {
      let area = await prisma.area.findFirst({ where: { tenantId, name: areaName } });
      if (!area) {
        area = await prisma.area.create({ data: { tenantId, name: areaName } });
      }

      for (const sysName of systems) {
        let sys = await prisma.system.findFirst({ where: { tenantId, areaId: area.id, name: sysName } });

        let teamId = null;
        if (systemTeams[sysName]) {
          const team = await prisma.team.findFirst({ where: { tenantId, name: systemTeams[sysName] } });
          if (team) teamId = team.id;
        }

        if (!sys) {
          await prisma.system.create({ data: { tenantId, areaId: area.id, name: sysName, autoAssignTeamId: teamId } });
        } else {
          await prisma.system.update({ where: { id: sys.id }, data: { autoAssignTeamId: teamId } });
        }
      }
    }
    return NextResponse.json({ status: 'success' });
  }
  
    if (action === 'SAVE_QR_SETTINGS') {
      const incoming = (body.qrSettings && typeof body.qrSettings === 'object') ? body.qrSettings : {};
      const ALLOWED_QR_CONFIG_KEYS = [
        'mode',
        'start',
        'end',
        'autoAssignQrToWorker',
        'qrDutyWorkerIds',
        'dutyWorkersByTeam',
        'inspectorPin',
        'requireInspectorPin',
        'hiddenQrDepartments'
      ] as const;

      const sanitizedPatch: Record<string, any> = {};
      for (const key of ALLOWED_QR_CONFIG_KEYS) {
        if (incoming[key] !== undefined) {
          sanitizedPatch[key] = incoming[key];
        }
      }

      const savedQr = await updateTenantQrSettingsAtomic(tenantId, (rawQr, freshNorm) => ({
        ...rawQr,
        ...freshNorm,
        ...sanitizedPatch,
        // Always keep device registrations, push subscriptions, and OTP state intact on server
        inspectorDevices: freshNorm.inspectorDevices,
        workerPushSubscriptions: freshNorm.workerPushSubscriptions
      }));
      return NextResponse.json({
        status: 'success',
        qrSettings: getNormalizedQrSettings({ id: tenantId, qrSettings: savedQr })
      });
    }

  if (action === 'SAVE_INTEGRATIONS') {
    const { telegramBotToken, telegramChatId, whatsappInstance, whatsappToken } = body;
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { 
        telegramBotToken: telegramBotToken || null,
        telegramChatId: telegramChatId || null,
        whatsappInstance: whatsappInstance || null,
        whatsappToken: whatsappToken || null,
      }
    });
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'UNMARK_PRINTED') {
    const ids = (body.tasks || []).map((t: any) => t.id).filter(Boolean);
    if (ids.length > 0) {
      await prisma.task.updateMany({
        where: { tenantId, id: { in: ids } },
        data: { status: 'NEW', workerId: null, isSentToApp: false, updatedAt: new Date() }
      });
    }
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'MOVE_TASK') {
    const { taskId, teamName } = body;
    const dbTask = await prisma.task.findFirst({ where: { tenantId, id: taskId } });
    if (dbTask && teamName) {
      const team = await prisma.team.upsert({
        where: { tenantId_name: { tenantId, name: teamName } },
        update: {},
        create: { tenantId, name: teamName }
      });
      await prisma.task.update({
        where: { id: taskId },
        data: { teamId: team.id }
      });
    }
    const teamsDb = await prisma.team.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' } });
    const teamsData = teamsDb.map(t => ({ id: t.id, name: t.name }));
    return NextResponse.json({ status: 'success', teams: teamsData });
  }

  if (action === 'EDIT_DEFECT') {
    const { taskId, newDefect } = body;
    const dbTask = await prisma.task.findFirst({ where: { tenantId, id: taskId } });
    if (dbTask) {
      await prisma.task.update({
        where: { id: taskId },
        data: { notes: newDefect }
      });
    }
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'CLOSE_TASK') {
    const { id, room, tasks } = body;
    
    if (tasks && Array.isArray(tasks)) {
      const taskIds = tasks.map((t: any) => t?.id).filter(Boolean);
      if (taskIds.length > 0) {
        await prisma.task.updateMany({
          where: { tenantId, id: { in: taskIds } },
          data: { status: 'CLOSED', photoUrl: null, afterPhotoUrl: null, updatedAt: new Date() }
        });
      }
      return NextResponse.json({ status: 'success' });
    }

    let dbTask = null;
    if (id) {
      dbTask = await prisma.task.findUnique({ where: { id } });
    } else if (room) {
      dbTask = await prisma.task.findFirst({
        where: { tenantId, room: String(room), status: { in: ['NEW', 'IN_PROGRESS', 'COMPLETED'] } }
      });
    }
    
    if (dbTask) {
        await prisma.task.update({
          where: { id: dbTask.id },
          data: { 
            status: 'CLOSED',
            photoUrl: null,
            afterPhotoUrl: null
          }
        });
    }
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'MARK_PRINTED') {
    if (tenant.status === 'UNPAID') {
      return NextResponse.json({ error: 'UNPAID_LIMIT', message: 'Необходимо оплатить сервис для продолжения работы.' }, { status: 403 });
    }
    const { tasks, worker } = body;
    let workerId = null;
    if (worker) {
      const w = await prisma.user.findFirst({ where: { tenantId, name: worker, role: 'WORKER' } });
      if (w) workerId = w.id;
    }
    const ids = (tasks || []).map((t: any) => t.id).filter(Boolean);
    if (ids.length > 0) {
      await prisma.task.updateMany({
        where: { tenantId, id: { in: ids } },
        data: { status: 'IN_PROGRESS', workerId, updatedAt: new Date() }
      });
    }
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'TRANSLATE_TASKS') {
    if (tenant.status === 'UNPAID') {
      return NextResponse.json({ error: 'UNPAID_LIMIT', message: 'Необходимо оплатить сервис для продолжения работы.' }, { status: 403 });
    }
    const { targetLang, tasks } = body;
    if (!targetLang || !tasks || !Array.isArray(tasks)) {
      return NextResponse.json({ status: 'error', message: 'Invalid payload' }, { status: 400 });
    }

    const translations = await Promise.all(
      tasks.map(async (t: any) => {
        const [trDefect, trComment] = await Promise.all([
          t.defect ? translateCached(t.defect, targetLang) : Promise.resolve(''),
          t.comment ? translateCached(t.comment, targetLang) : Promise.resolve('')
        ]);

        return {
          id: t.id,
          defect: trDefect || t.defect || '',
          comment: trComment || t.comment || '',
          actT: t.actT === 'החלפה' ? (targetLang==='ru'?'Замена':(targetLang==='ar'?'استبدال':'Replace')) : (targetLang==='ru'?'Ремонт':(targetLang==='ar'?'إصلاح':'Repair'))
        };
      })
    );
    
    const labelsMap: Record<string, any> = {
        'ru': { room: 'Комната: ', name: 'Имя: ', date: 'Дата: ', sign: 'Подпись: ' },
        'en': { room: 'Room: ', name: 'Name: ', date: 'Date: ', sign: 'Signature: ' },
        'ar': { room: 'غرفة: ', name: 'الاسم: ', date: 'تاريخ: ', sign: 'توقيع: ' }
    };
    const labels = labelsMap[targetLang] || { room: 'חדר: ', name: 'שם: ', date: 'תאריך: ', sign: 'חתימה: ' };
    
    if (translations.length > 0) {
        (translations[0] as any).labels = labels;
    }
    
    return NextResponse.json({ status: 'success', translations });
  }

  if (action === 'UPDATE_TASK_COMMENT') {
    const { id, comment } = body;
    if (id && comment !== undefined) {
      await prisma.task.update({
        where: { id },
        data: { notes: comment }
      });
    }
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'GET_WORKER_TASKS') {
    const { workerId, lang } = body;
    if (!workerId) return NextResponse.json({ error: 'Missing workerId' }, { status: 400 });
    const targetLang = ['he', 'ru', 'ar', 'en'].includes(lang) ? lang : 'he';

    const worker = await prisma.user.findUnique({ 
      where: { id: workerId },
      include: { team: true }
    });
    if (!worker || worker.tenantId !== tenantId) return NextResponse.json({ error: 'Worker not found' }, { status: 404 });

    const whereClause: any = {
      tenantId,
      status: { in: ['NEW', 'IN_PROGRESS'] },
      isSentToApp: true,
      OR: [
        { workerId: worker.id }
      ]
    };
    
    if (worker.teamId) {
      whereClause.OR.push({ teamId: worker.teamId, workerId: null });
    }

    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    // Delta SyncKey check: skip heavy JOIN queries & translations when worker's tasks haven't changed
    const [activeAgg, doneAgg] = await Promise.all([
      prisma.task.aggregate({
        where: whereClause,
        _count: { _all: true },
        _max: { updatedAt: true }
      }),
      prisma.task.aggregate({
        where: {
          tenantId,
          workerId: worker.id,
          status: { in: ['COMPLETED', 'CLOSED'] },
          updatedAt: { gte: twentyFourHoursAgo }
        },
        _count: { _all: true },
        _max: { updatedAt: true }
      })
    ]);

    const syncKey = `${targetLang}|${worker.name}|${worker.team?.name || ''}|${activeAgg._count._all}:${activeAgg._max.updatedAt ? activeAgg._max.updatedAt.getTime() : 0}|${doneAgg._count._all}:${doneAgg._max.updatedAt ? doneAgg._max.updatedAt.getTime() : 0}`;
    if (body.lastSyncKey && body.lastSyncKey === syncKey) {
      return NextResponse.json({ status: 'unchanged', syncKey });
    }

    const [tasksDb, completedTodayDb] = await Promise.all([
      prisma.task.findMany({
        where: whereClause,
        include: {
          department: true,
          area: true,
          system: true,
          team: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.task.findMany({
        where: {
          tenantId,
          workerId: worker.id,
          status: { in: ['COMPLETED', 'CLOSED'] },
          updatedAt: { gte: twentyFourHoursAgo }
        },
        include: {
          department: true,
          system: true
        },
        orderBy: { updatedAt: 'desc' },
        take: 30
      })
    ]);

    const rawTeamName = worker.team?.name || '';
    const trWorkerTeamName = targetLang !== 'he' && rawTeamName ? await translateCached(rawTeamName, targetLang) : rawTeamName;

    const tasks = await Promise.all(tasksDb.map(async (t) => {
      // 1. Resolve Department and Room (including legacy QR "Dept / Room" format)
      let origDept = t.department?.name || '';
      let origRoom = t.room || '';
      if ((origDept === 'QR' || !origDept) && origRoom.includes(' / ')) {
        const parts = origRoom.split(' / ');
        origDept = parts[0];
        origRoom = parts.slice(1).join(' / ');
      }
      if (!origDept) origDept = 'כללי';

      const origArea = t.area?.name || '';
      const origSystem = t.system?.name || '';
      const origCustomDefect = t.customDefectName || '';
      const origInspector = t.inspectorName || '';

      // Combine system + customDefectName so neither is ever lost
      let combinedDefectOrig = origSystem;
      if (origCustomDefect) {
        if (!combinedDefectOrig) {
          combinedDefectOrig = origCustomDefect;
        } else if (origCustomDefect !== origSystem && !origCustomDefect.includes('דיווח מהמחלקה')) {
          combinedDefectOrig = `${origSystem} — ${origCustomDefect}`;
        }
      }
      if (!combinedDefectOrig) combinedDefectOrig = 'משימת אחזקה';

      const isQr = Boolean(
        origCustomDefect.includes('דיווח מהמחלקה') ||
        origCustomDefect.includes('תקלה חדשה') ||
        origInspector.includes('(QR)') ||
        origInspector.includes('צוות') ||
        t.department?.name === 'QR'
      );

      // 2. Parse notes to separate Manager Rework instructions, Worker acceptance tag, Worker history, and Original description
      const rawNotes = t.notes || '';
      const workerAccepted = rawNotes.includes('[אושר לביצוע ע"י עובד]');
      const lines = rawNotes.split('\n').map(l => l.trim()).filter(Boolean);
      const reworkLines: string[] = [];
      const generalLines: string[] = [];

      for (const line of lines) {
        if (line === '[אושר לביצוע ע"י עובד]') {
          continue;
        }
        if (line.startsWith('[הוחזר לתיקון') || line.startsWith('[ДОРАБОТКА')) {
          const cleanRework = line.replace(/^\[.*?\]:\s*/, '').trim();
          if (cleanRework) reworkLines.push(cleanRework);
        } else {
          const cleanGeneral = line
            .replace(/^\[עובד\]:\s*/, '🛠️ ')
            .replace(/^\[מנהל\]:\s*/, '👨‍💼 ');
          generalLines.push(cleanGeneral);
        }
      }

      const isRework = reworkLines.length > 0 || rawNotes.includes('[הוחזר לתיקון');
      const origReworkNote = reworkLines.join('\n');
      const origGeneralNotes = generalLines.join('\n');

      // 3. Reuse persistent DB translation cache when task text is unchanged; otherwise translate & persist without bumping updatedAt
      const translationSig = `${origDept}|${origRoom}|${origArea}|${origSystem}|${origCustomDefect}|${origGeneralNotes}|${origReworkNote}|${origInspector}`;
      const persistedMap = ((t as any).translations && typeof (t as any).translations === 'object')
        ? ((t as any).translations as Record<string, any>)
        : {};
      const cachedLangEntry = persistedMap[targetLang];

      let trDept = origDept;
      let trRoom = origRoom;
      let trArea = origArea;
      let trSystem = origSystem;
      let trCustomDefect = origCustomDefect;
      let trDefect = combinedDefectOrig;
      let trGeneralNotes = origGeneralNotes;
      let trReworkNote = origReworkNote;
      let trInspector = origInspector;

      if (cachedLangEntry && cachedLangEntry.sig === translationSig) {
        trDept = cachedLangEntry.trDept ?? origDept;
        trRoom = cachedLangEntry.trRoom ?? origRoom;
        trArea = cachedLangEntry.trArea ?? origArea;
        trSystem = cachedLangEntry.trSystem ?? origSystem;
        trCustomDefect = cachedLangEntry.trCustomDefect ?? origCustomDefect;
        trDefect = cachedLangEntry.trDefect ?? combinedDefectOrig;
        trGeneralNotes = cachedLangEntry.trGeneralNotes ?? origGeneralNotes;
        trReworkNote = cachedLangEntry.trReworkNote ?? origReworkNote;
        trInspector = cachedLangEntry.trInspector ?? origInspector;
      } else {
        if (targetLang === 'he') {
          trGeneralNotes = origGeneralNotes ? await translateCached(origGeneralNotes, 'he') : '';
        } else {
          [
            trDept,
            trRoom,
            trArea,
            trSystem,
            trCustomDefect,
            trDefect,
            trGeneralNotes,
            trReworkNote,
            trInspector
          ] = await Promise.all([
            translateCached(origDept, targetLang),
            translateCached(origRoom, targetLang),
            origArea ? translateCached(origArea, targetLang) : Promise.resolve(''),
            origSystem ? translateCached(origSystem, targetLang) : Promise.resolve(''),
            origCustomDefect ? translateCached(origCustomDefect, targetLang) : Promise.resolve(''),
            translateCached(combinedDefectOrig, targetLang),
            origGeneralNotes ? translateCached(origGeneralNotes, targetLang) : Promise.resolve(''),
            origReworkNote ? translateCached(origReworkNote, targetLang) : Promise.resolve(''),
            origInspector ? translateCached(origInspector, targetLang) : Promise.resolve('')
          ]);
        }

        // Persist asynchronously via raw SQL so updatedAt stays untouched and ETag/syncKey are unaffected
        const nextEntry = {
          sig: translationSig,
          trDept,
          trRoom,
          trArea,
          trSystem,
          trCustomDefect,
          trDefect,
          trGeneralNotes,
          trReworkNote,
          trInspector
        };
        const updatedJson = JSON.stringify({ ...persistedMap, [targetLang]: nextEntry });
        prisma.$executeRaw`UPDATE "Task" SET "translations" = ${updatedJson}::jsonb WHERE "id" = ${t.id}`.catch(() => {});
      }

      return {
        id: t.id,
        stateKey: `${t.id}_${t.updatedAt.getTime()}`,
        timestamp: t.createdAt.getTime(),
        updatedAt: t.updatedAt.getTime(),
        dateStr: new Date(t.createdAt).toLocaleString('ru-RU', { timeZone: 'Asia/Jerusalem' }),
        department: trDept || origDept,
        origDepartment: origDept,
        room: trRoom || origRoom,
        origRoom: origRoom,
        area: trArea || origArea,
        origArea: origArea,
        system: trSystem || origSystem,
        customDefectName: trCustomDefect || origCustomDefect,
        defect: trDefect || combinedDefectOrig,
        origDefect: combinedDefectOrig,
        actionType: t.actionType === 'REPLACE' ? 1 : 2,
        notes: trGeneralNotes,
        origNotes: origGeneralNotes,
        reworkNote: trReworkNote,
        origReworkNote: origReworkNote,
        isRework,
        isQr,
        workerAccepted,
        inspector: trInspector || origInspector,
        photoUrl: t.photoUrl || '',
        status: t.status,
        team: trWorkerTeamName || t.team?.name || '',
        workerId: t.workerId
      };
    }));

    // Sort: 1. Rework tasks at top, 2. Urgent QR tasks next, 3. Newest first
    tasks.sort((a, b) => {
      if (Number(b.isRework) !== Number(a.isRework)) return Number(b.isRework) - Number(a.isRework);
      if (Number(b.isQr) !== Number(a.isQr)) return Number(b.isQr) - Number(a.isQr);
      return b.updatedAt - a.updatedAt;
    });

    // Translate completedToday defects in parallel
    const completedToday = await Promise.all(
      completedTodayDb.map(async (ct) => {
        let deptName = ct.department?.name || 'כללי';
        let roomName = ct.room || '';
        if ((deptName === 'QR' || !deptName) && roomName.includes(' / ')) {
          const parts = roomName.split(' / ');
          deptName = parts[0];
          roomName = parts.slice(1).join(' / ');
        }
        const rawDef = ct.system?.name || ct.customDefectName || 'משימת אחזקה';
        const [trDept, trRoom, trDefect] = targetLang === 'he'
          ? [deptName, roomName, rawDef]
          : await Promise.all([
              translateCached(deptName, targetLang),
              translateCached(roomName, targetLang),
              translateCached(rawDef, targetLang)
            ]);
        return {
          id: ct.id,
          dept: trDept || deptName,
          room: trRoom || roomName,
          defect: trDefect || rawDef,
          status: ct.status,
          completedAtStr: formatIsraelDateStr(ct.updatedAt),
          hasAfterPhoto: Boolean(ct.afterPhotoUrl)
        };
      })
    );

    return NextResponse.json({ 
      status: 'success',
      syncKey,
      tasks,
      completedToday,
      tenantName: tenant.name,
      vapidPublicKey: VAPID_PUBLIC_KEY,
      worker: { 
        id: worker.id, 
        name: worker.name, 
        teamId: worker.teamId, 
        teamName: trWorkerTeamName || rawTeamName 
      } 
    });
  }

  if (action === 'SAVE_WORKER_PUSH_SUBSCRIPTION') {
    const { workerId, lang, subscription } = body;
    if (
      !workerId ||
      !subscription ||
      typeof subscription.endpoint !== 'string' ||
      !subscription.endpoint.startsWith('https://')
    ) {
      return NextResponse.json({ error: 'Invalid subscription payload' }, { status: 400 });
    }
    const worker = await prisma.user.findUnique({ where: { id: workerId } });
    if (!worker || worker.tenantId !== tenantId) {
      return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
    }

    await updateTenantQrSettingsAtomic(tenantId, (rawQr, freshNorm) => {
      const existingSubs: any[] = Array.isArray(freshNorm.workerPushSubscriptions)
        ? [...freshNorm.workerPushSubscriptions]
        : [];
      const filtered = existingSubs.filter((s: any) => s?.subscription?.endpoint !== subscription.endpoint);
      filtered.push({
        workerId: worker.id,
        teamId: worker.teamId || null,
        lang: ['he', 'ru', 'ar', 'en'].includes(lang) ? lang : 'he',
        subscription,
        updatedAt: new Date().toISOString()
      });
      return {
        ...rawQr,
        ...freshNorm,
        workerPushSubscriptions: filtered.slice(-100)
      };
    });

    return NextResponse.json({ status: 'success' });
  }

  if (action === 'ADMIN_CREATE_TASK') {
    if (tenant.status === 'UNPAID') {
      return NextResponse.json({ error: 'UNPAID_LIMIT', message: 'Необходимо оплатить сервис для продолжения работы.' }, { status: 403 });
    }
    const { department, room, teamName, defect, actionType, comment, photo, workerName } = body;
    if (!room && !defect && !comment) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const deptRecord = await findOrCreateDepartmentAtomic(tenantId, department || 'כללי');

    let workerRecord = null;
    if (workerName && workerName.trim()) {
      workerRecord = await prisma.user.findFirst({ where: { tenantId, name: workerName.trim(), role: 'WORKER' } });
    }

    let teamRecord = null;
    if (teamName && teamName.trim()) {
      const cleanTeamName = teamName.trim();
      teamRecord = await prisma.team.upsert({
        where: { tenantId_name: { tenantId, name: cleanTeamName } },
        update: {},
        create: { tenantId, name: cleanTeamName }
      });
    } else if (workerRecord?.teamId) {
      teamRecord = await prisma.team.findUnique({ where: { id: workerRecord.teamId } });
    }

    const finalPhotoUrl = photo ? await uploadToImgBB(photo) : null;

    // Translate defect & comment to Hebrew if written in Russian/English/Arabic so DB stays consistent
    const rawDefect = (defect || 'משימת מנהל').trim();
    const rawComment = (comment || '').trim();
    const [heDefect, heComment] = await Promise.all([
      translateCached(rawDefect, 'he'),
      rawComment ? translateCached(rawComment, 'he') : Promise.resolve('')
    ]);

    const finalDefect = heDefect && heDefect !== rawDefect ? `${heDefect} (${rawDefect})` : rawDefect;
    const finalNotes = heComment && heComment !== rawComment ? `${heComment}\n(${rawComment})` : rawComment;

    const newTask = await prisma.task.create({
      data: {
        tenantId,
        departmentId: deptRecord.id,
        room: String(room || 'כללי').trim(),
        teamId: teamRecord ? teamRecord.id : null,
        customDefectName: finalDefect,
        actionType: Number(actionType) === 1 ? 'REPLACE' : 'REPAIR',
        inspectorName: 'מנהל מערכת',
        notes: finalNotes,
        photoUrl: finalPhotoUrl,
        status: workerRecord ? 'IN_PROGRESS' : 'NEW',
        workerId: workerRecord ? workerRecord.id : null,
        isSentToApp: Boolean(workerRecord)
      }
    });

    if (workerRecord) {
      const targetWorkerId = workerRecord.id;
      runInBackground(async () => {
        await sendWorkerPushNotifications(tenant, {
          workerIds: [targetWorkerId],
          room: String(room || 'כללי').trim(),
          defect: rawDefect
        });
      });
    }

    return NextResponse.json({ status: 'success', task: newTask });
  }

  if (action === 'REWORK_TASK') {
    const { taskId, workerName, returnToOpen, comment } = body;
    if (!taskId) return NextResponse.json({ error: 'Missing taskId' }, { status: 400 });

    const dbTask = await prisma.task.findFirst({ where: { tenantId, id: taskId }, include: { system: true } });
    if (!dbTask) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    let updatedNotes = dbTask.notes || '';
    if (comment && comment.trim()) {
      const cleanComment = comment.trim();
      const heComment = await translateCached(cleanComment, 'he');
      const formattedComment = heComment && heComment !== cleanComment ? `${heComment} (${cleanComment})` : cleanComment;
      const reworkLine = `[הוחזר לתיקון ע"י מנהל]: ${formattedComment}`;
      updatedNotes = updatedNotes ? `${updatedNotes}\n${reworkLine}` : reworkLine;
    } else if (!updatedNotes.includes('[הוחזר לתיקון')) {
      updatedNotes = updatedNotes ? `${updatedNotes}\n[הוחזר לתיקון ע"י מנהל]: נדרשת השלמה / בדיקה חוזרת` : `[הוחזר לתיקון ע"י מנהל]: נדרשת השלמה / בדיקה חוזרת`;
    }

    if (returnToOpen || !workerName) {
      await prisma.task.update({
        where: { id: dbTask.id },
        data: {
          status: 'NEW',
          workerId: null,
          isSentToApp: false,
          afterPhotoUrl: null,
          notes: updatedNotes
        }
      });
    } else {
      const worker = await prisma.user.findFirst({ where: { tenantId, name: workerName, role: 'WORKER' } });
      const targetWorkerId = worker ? worker.id : dbTask.workerId;
      await prisma.task.update({
        where: { id: dbTask.id },
        data: {
          status: 'IN_PROGRESS',
          workerId: targetWorkerId,
          teamId: worker?.teamId || dbTask.teamId,
          isSentToApp: true,
          afterPhotoUrl: null,
          notes: updatedNotes
        }
      });
      if (targetWorkerId) {
        runInBackground(async () => {
          await sendWorkerPushNotifications(tenant, {
            workerIds: [targetWorkerId],
            room: dbTask.room,
            defect: dbTask.system?.name || dbTask.customDefectName || 'משימה',
            isRework: true
          });
        });
      }
    }

    return NextResponse.json({ status: 'success' });
  }

  if (action === 'SEND_TO_APP') {
    if (tenant.status === 'UNPAID') {
      return NextResponse.json({ error: 'UNPAID_LIMIT', message: 'Необходимо оплатить сервис для продолжения работы.' }, { status: 403 });
    }
    const { taskIds, workerName } = body;
    if (!taskIds || !Array.isArray(taskIds)) return NextResponse.json({ error: 'Missing taskIds' }, { status: 400 });
    
    let workerId: string | undefined = undefined;
    if (workerName) {
      const worker = await prisma.user.findFirst({ where: { tenantId, name: workerName } });
      if (worker) workerId = worker.id;
    }

    await prisma.task.updateMany({
      where: { id: { in: taskIds }, tenantId },
      data: { 
        isSentToApp: true,
        status: 'IN_PROGRESS',
        updatedAt: new Date(),
        ...(workerId ? { workerId } : {})
      }
    });

    const affectedTasks = await prisma.task.findMany({
      where: { id: { in: taskIds }, tenantId },
      include: { system: true }
    });
    const notifyWorkerIds = Array.from(new Set(affectedTasks.map(t => t.workerId).filter(Boolean))) as string[];
    const notifyTeamIds = Array.from(new Set(affectedTasks.map(t => t.teamId).filter(Boolean))) as string[];
    const firstTask = affectedTasks[0];

    runInBackground(async () => {
      await sendWorkerPushNotifications(tenant, {
        workerIds: notifyWorkerIds,
        teamIds: notifyTeamIds,
        room: firstTask?.room,
        defect: firstTask?.system?.name || firstTask?.customDefectName || 'משימה חדשה',
        count: affectedTasks.length
      });
    });

    return NextResponse.json({ status: 'success' });
  }

  if (action === 'WORKER_ACCEPT_TASK') {
    const { taskId, workerId } = body;
    if (!taskId || !workerId) return NextResponse.json({ error: 'Missing params' }, { status: 400 });

    const [task, worker] = await Promise.all([
      prisma.task.findUnique({ where: { id: taskId } }),
      prisma.user.findUnique({ where: { id: workerId } })
    ]);
    if (!task || task.tenantId !== tenantId || !worker || worker.tenantId !== tenantId) {
      return NextResponse.json({ error: 'Forbidden or not found' }, { status: 403 });
    }

    const currentNotes = task.notes || '';
    const acceptTag = '[אושר לביצוע ע"י עובד]';
    const nextNotes = currentNotes.includes(acceptTag)
      ? currentNotes
      : (currentNotes ? `${currentNotes}\n${acceptTag}` : acceptTag);

    await prisma.task.update({
      where: { id: taskId },
      data: {
        status: task.status === 'NEW' ? 'IN_PROGRESS' : task.status,
        workerId: task.workerId || worker.id,
        notes: nextNotes
      }
    });
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'WORKER_MARK_COMPLETED') {
    const { taskId, workerId, afterPhotoUrl, comment } = body;
    if (!taskId || !workerId) return NextResponse.json({ error: 'Missing params' }, { status: 400 });

    const [task, worker] = await Promise.all([
      prisma.task.findUnique({ where: { id: taskId } }),
      prisma.user.findUnique({ where: { id: workerId } })
    ]);
    if (!task || task.tenantId !== tenantId || !worker || worker.tenantId !== tenantId) {
      return NextResponse.json({ error: 'Forbidden or not found' }, { status: 403 });
    }
    
    const updateData: any = {
      status: 'COMPLETED',
      workerId: workerId // mark that this worker completed it
    };
    if (afterPhotoUrl) updateData.afterPhotoUrl = await uploadToImgBB(afterPhotoUrl);
    
    if (comment) {
      const cleanComment = comment.trim();
      const heComment = await translateCached(cleanComment, 'he');
      const formattedWorkerComment = heComment && heComment !== cleanComment ? `${heComment} (${cleanComment})` : cleanComment;
      updateData.notes = task.notes ? task.notes + '\n[עובד]: ' + formattedWorkerComment : '[עובד]: ' + formattedWorkerComment;
    }

    await prisma.task.update({
      where: { id: taskId },
      data: updateData
    });
    return NextResponse.json({ status: 'success' });
  }

  if (action === 'GET_ALL_TASKS') {
    const tasksDb = await prisma.task.findMany({
      where: { tenantId },
      include: {
        department: true,
        system: true,
        team: true,
        worker: true
      },
      orderBy: { createdAt: 'desc' }
    });
    
    const tasks = tasksDb.map(t => {
      const isQr = Boolean(
        t.customDefectName?.includes('דיווח מהמחלקה') ||
        t.customDefectName?.includes('תקלה חדשה') ||
        t.inspectorName?.includes('(QR)') ||
        t.inspectorName?.includes('צוות') ||
        t.department?.name === 'QR'
      );
      let resolvedDept = t.department?.name || 'כללי';
      let resolvedRoom = t.room;
      if (resolvedDept === 'QR' && resolvedRoom.includes(' / ')) {
        const parts = resolvedRoom.split(' / ');
        resolvedDept = parts[0];
        resolvedRoom = parts.slice(1).join(' / ');
      }
      return {
        id: t.id,
        isQr,
        sheet: t.team?.name || (isQr ? 'QR' : 'כללי'),
        dept: resolvedDept,
        room: resolvedRoom,
        system: t.system?.name || t.customDefectName || 'אחר',
        defect: t.system?.name || t.customDefectName || 'אחר',
        inspector: t.inspectorName || 'מנהל',
        comment: t.notes || '',
        status: t.status === 'NEW' ? 'פתוח' : (t.status === 'IN_PROGRESS' ? 'בעבודה' : (t.status === 'CLOSED' ? 'סגור' : 'הושלם')),
        worker: t.worker?.name || '',
        team: t.team?.name || '',
        dateStr: formatIsraelDateStr(t.createdAt),
      };
    });
    return NextResponse.json({ status: 'success', tasks });
  }

  if (action === 'PROCESS_PAYMENT_RENEWAL') {
    const { planCode, billingCycle, cardDetails } = body;
    if (!planCode) return NextResponse.json({ error: 'Missing planCode' }, { status: 400 });

    const globalConfig = await getGlobalConfig();
    const selectedPlan = globalConfig.plans.find((p: any) => p.code === planCode) || globalConfig.plans[0];
    const amount = billingCycle === 'YEAR' ? (selectedPlan.priceYear || selectedPlan.priceMonth * 10) : selectedPlan.priceMonth;
    const monthsToAdd = billingCycle === 'YEAR' ? 12 : 1;

    // Compute new subscriptionEndsAt
    const now = new Date();
    let baseDate = now;
    if (tenant.subscriptionEndsAt && new Date(tenant.subscriptionEndsAt) > now) {
      baseDate = new Date(tenant.subscriptionEndsAt);
    }
    const newEndsAt = new Date(baseDate);
    newEndsAt.setMonth(newEndsAt.getMonth() + monthsToAdd);

    // Update tenant status to ACTIVE, plan, price and subscriptionEndsAt
    const updatedTenant = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        status: 'ACTIVE',
        plan: selectedPlan.code,
        price: Number(amount),
        subscriptionEndsAt: newEndsAt,
        maxInspectors: selectedPlan.maxInspectors || 1
      }
    });

    // Record invoice
    try {
      await prisma.invoice.create({
        data: {
          tenantId,
          type: 'INVOICE',
          amount: Number(amount),
          status: 'PAID',
          extraInspectors: 0
        }
      });
    } catch (invErr) {
      console.error('Failed to create invoice record:', invErr);
    }

    return NextResponse.json({
      status: 'success',
      message: 'המנוי חודש בהצלחה!',
      tenant: {
        id: updatedTenant.id,
        name: updatedTenant.name,
        status: updatedTenant.status,
        plan: updatedTenant.plan,
        price: updatedTenant.price,
        subscriptionEndsAt: updatedTenant.subscriptionEndsAt
      }
    });
  }

  if (action === 'REQUEST_SALES_CONTACT') {
    const { contactName, contactPhone, notes, requestedPlan } = body;
    await prisma.lead.create({
      data: {
        name: contactName || tenant.name,
        phone: contactPhone || tenant.contactPhone || '050-0000000',
        email: tenant.contactEmail || null,
        company: `${tenant.name} (${requestedPlan || tenant.plan}) - ${notes || 'פנייה לחידוש מנוי'}`,
        status: 'NEW'
      }
    });
    return NextResponse.json({ status: 'success', message: 'פנייתך התקבלה בהצלחה, ניצור קשר בהקדם' });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error: any) {
    console.error('Unhandled POST error:', error);
    return NextResponse.json({ error: 'Internal Server Error', details: error?.message || String(error) }, { status: 500 });
  }
}
