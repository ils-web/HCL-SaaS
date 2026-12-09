import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getEffectiveSuperadminCredentials,
  sendTelegramMessage,
  updateSuperadminAuthConfig,
  verifySuperadminToken
} from '@/lib/superadminAuth';
import { hashPassword, verifyPassword } from '@/lib/passwordHash';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

// Вспомогательная функция для проверки авторизации
async function isAuthenticated(req: Request) {
  return verifySuperadminToken(req);
}

export const DEFAULT_PLANS = [
  {
    id: "plan_free",
    code: "FREE",
    name: "חינם מלא (Free VIP)",
    priceMonth: 0,
    priceYear: 0,
    description: "גרסה מלאה ללא עלות וללא הגבלת זמן",
    maxInspectors: 999,
    maxTeams: 999,
    features: [
      "כל הפיצ'רים פתוחים ללא הגבלה",
      "ללא הגבלת מפקחים וצוותים",
      "ללא הגבלת זמן תוקף",
      "הפקת דוחות ואינטגרציות מלאות"
    ],
    isPopular: false
  },
  {
    id: "plan_basic",
    code: "BASIC",
    name: "בסיסי (Basic)",
    priceMonth: 350,
    priceYear: 3500,
    description: "מתאים למוסדות קטנים ומחלקות בודדות",
    maxInspectors: 1,
    maxTeams: 2,
    features: [
      "עד 2 צוותי עבודה",
      "מפקח 1 מורשה",
      "הפקת דוחות וכרטיסי עבודה",
      "הדפסה ושליחה ל-Worker App",
      "גיבוי וייצוא נתונים (CSV)"
    ],
    isPopular: false
  },
  {
    id: "plan_pro",
    code: "PRO",
    name: "מקצועי (Pro)",
    priceMonth: 550,
    priceYear: 5500,
    description: "הפתרון המומלץ לבתי מלון, בתי חולים וארגונים",
    maxInspectors: 3,
    maxTeams: 10,
    features: [
      "ללא הגבלת צוותי עבודה",
      "עד 3 מפקחים מורשים",
      "אינטגרציה לטלגרם ו-WhatsApp",
      "דוחות מנהל ופחת מתקדמים",
      "עדיפות בתמיכה טכנית 24/7"
    ],
    isPopular: true
  },
  {
    id: "plan_enterprise",
    code: "ENTERPRISE",
    name: "ארגוני (Enterprise)",
    priceMonth: 850,
    priceYear: 8500,
    description: "לחברות ניהול רשתות ומתחמים מרובים",
    maxInspectors: 10,
    maxTeams: 999,
    features: [
      "ללא הגבלת מפקחים וצוותים",
      "חיבורי API ומערכות צד ג'",
      "התאמה אישית של תבניות דוח",
      "ליווי ומנהל לקוח אישי ייעודי",
      "SLA והתחייבות לזמינות 99.9%"
    ],
    isPopular: false
  }
];

export const DEFAULT_PAYMENT_CONFIG = {
  provider: "CARDCOM", // CARDCOM | TRANZILA | MESHULAM | STRIPE | TEST
  terminalNumber: "",
  apiKey: "",
  apiSecret: "",
  isLive: false,
  currency: "ILS",
  webhookUrl: "",
  description: "מערכת סליקה מאובטחת"
};

export async function getGlobalConfig() {
  try {
    let sys = await prisma.tenant.findFirst({ where: { name: '__SYSTEM_GLOBAL_CONFIG__' } });
    if (!sys) {
      sys = await prisma.tenant.create({
        data: {
          name: '__SYSTEM_GLOBAL_CONFIG__',
          plan: 'SYSTEM',
          status: 'ACTIVE',
          qrSettings: {
            plans: DEFAULT_PLANS,
            paymentConfig: DEFAULT_PAYMENT_CONFIG
          }
        }
      });
    }
    const settings = (sys.qrSettings as any) || {};
    return {
      plans: settings.plans || DEFAULT_PLANS,
      paymentConfig: settings.paymentConfig || DEFAULT_PAYMENT_CONFIG
    };
  } catch (e) {
    console.error('Error fetching global config:', e);
    return { plans: DEFAULT_PLANS, paymentConfig: DEFAULT_PAYMENT_CONFIG };
  }
}

export async function saveGlobalConfig(updates: { plans?: any; paymentConfig?: any }) {
  let sys = await prisma.tenant.findFirst({ where: { name: '__SYSTEM_GLOBAL_CONFIG__' } });
  const currentSettings = ((sys?.qrSettings as any) || {});
  const newSettings = {
    ...currentSettings,
    ...(updates.plans ? { plans: updates.plans } : {}),
    ...(updates.paymentConfig ? { paymentConfig: updates.paymentConfig } : {})
  };
  if (!sys) {
    sys = await prisma.tenant.create({
      data: {
        name: '__SYSTEM_GLOBAL_CONFIG__',
        plan: 'SYSTEM',
        status: 'ACTIVE',
        qrSettings: newSettings
      }
    });
  } else {
    sys = await prisma.tenant.update({
      where: { id: sys.id },
      data: { qrSettings: newSettings }
    });
  }
  return sys.qrSettings;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action');

  if (action !== 'AUTH' && !(await isAuthenticated(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    switch (action) {
      case 'AUTH': {
        const pwd = searchParams.get('pwd');
        const { effectivePassword } = await getEffectiveSuperadminCredentials();
        if (pwd && verifyPassword(pwd, effectivePassword)) {
          return NextResponse.json({ success: true, token: pwd });
        }
        return NextResponse.json({ success: false }, { status: 401 });
      }

      case 'GET_SUPERADMIN_SECURITY': {
        const {
          effectiveUsername,
          recoveryTelegramBotToken,
          recoveryTelegramChatId
        } = await getEffectiveSuperadminCredentials();
        const tenantTelegramSources = await prisma.tenant.findMany({
          where: {
            NOT: { name: '__SYSTEM_GLOBAL_CONFIG__' },
            telegramBotToken: { not: null },
            telegramChatId: { not: null }
          },
          select: {
            id: true,
            name: true,
            telegramBotToken: true,
            telegramChatId: true
          }
        });
        return NextResponse.json({
          success: true,
          security: {
            username: effectiveUsername,
            hasTelegram: Boolean(recoveryTelegramBotToken && recoveryTelegramChatId),
            recoveryTelegramBotToken,
            recoveryTelegramChatId
          },
          tenantTelegramSources: tenantTelegramSources.filter(
            (t) => t.telegramBotToken && t.telegramChatId
          )
        });
      }

      case 'DASHBOARD_STATS':
        const totalTenants = await prisma.tenant.count({ where: { NOT: { name: '__SYSTEM_GLOBAL_CONFIG__' } } });
        const activeTenants = await prisma.tenant.count({ where: { status: 'ACTIVE', NOT: { name: '__SYSTEM_GLOBAL_CONFIG__' } } });
        const totalLeads = await prisma.lead.count();
        const newLeads = await prisma.lead.count({ where: { status: 'NEW' } });
        const totalTasks = await prisma.task.count();
        
        return NextResponse.json({
          success: true,
          stats: { totalTenants, activeTenants, totalLeads, newLeads, totalTasks }
        });

      case 'GET_TENANTS':
        const tenantsDb = await prisma.tenant.findMany({
          where: { NOT: { name: '__SYSTEM_GLOBAL_CONFIG__' } },
          orderBy: { createdAt: 'desc' },
          include: {
            users: {
              where: { role: 'ADMIN' },
              orderBy: { createdAt: 'asc' },
              select: { id: true, name: true, email: true, password: true }
            },
            _count: {
              select: { users: true, tasks: true }
            }
          }
        });
        const tenants = tenantsDb.map(t => {
          const primaryAdmin = t.users?.[0] || null;
          return {
            ...t,
            adminUserId: primaryAdmin?.id || null,
            adminEmail: primaryAdmin?.email || '',
            adminPassword: '',
            adminPasswordProtected: Boolean(primaryAdmin?.password)
          };
        });
        return NextResponse.json({ success: true, tenants });

      case 'GET_PLANS':
        const globalConfig = await getGlobalConfig();
        return NextResponse.json({ success: true, plans: globalConfig.plans });

      case 'GET_PAYMENT_CONFIG':
        const paymentCfg = await getGlobalConfig();
        return NextResponse.json({ success: true, paymentConfig: paymentCfg.paymentConfig });

      case 'GET_LEADS':
        const leads = await prisma.lead.findMany({
          orderBy: { createdAt: 'desc' }
        });
        return NextResponse.json({ success: true, leads });

      default:
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
    }
  } catch (error) {
    console.error('Superadmin GET API Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action } = body;

    // CREATE_LEAD доступно без авторизации (для лендинга)
    if (action === 'CREATE_LEAD') {
      const rl = checkRateLimit(`lead:${getClientIp(req)}`, 10, 10 * 60 * 1000);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: `Too many requests. Try again in ${rl.retryAfterSec}s.` },
          { status: 429 }
        );
      }
      const { name, phone, email, company } = body;
      if (!name || !phone) return NextResponse.json({ error: 'Name and phone required' }, { status: 400 });
      
      const newLead = await prisma.lead.create({
        data: { name, phone, email, company }
      });
      return NextResponse.json({ success: true, lead: newLead });
    }

    // Все остальные POST действия требуют авторизации
    if (!(await isAuthenticated(req))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    switch (action) {
      case 'CREATE_TENANT':
        const { name, plan, price, maxInspectors, contactEmail, contactPhone, adminEmail, adminPassword } = body;
        
        if (!adminEmail || !adminPassword) {
          return NextResponse.json({ error: 'adminEmail and adminPassword are required for new tenants' }, { status: 400 });
        }

        const cleanAdminEmail = String(adminEmail).trim();
        const cleanAdminPassword = String(adminPassword).trim();

        const existingEmailUser = await prisma.user.findUnique({ where: { email: cleanAdminEmail } });
        if (existingEmailUser) {
          return NextResponse.json({ error: 'שם משתמש / אימייל זה כבר בשימוש על ידי לקוח אחר' }, { status: 400 });
        }

        const newTenant = await prisma.tenant.create({
          data: {
            name,
            plan: plan || 'FREE',
            price: Number(price) || 0,
            maxInspectors: Number(maxInspectors) || 1,
            contactEmail,
            contactPhone,
            status: 'ACTIVE',
            users: {
              create: {
                email: cleanAdminEmail,
                password: hashPassword(cleanAdminPassword),
                role: 'ADMIN',
                name: 'Menahel'
              }
            }
          },
          include: { users: true }
        });
        return NextResponse.json({ success: true, tenant: newTenant });

      case 'RESET_TENANT_PASSWORD':
        const { tenantId, newEmail, newPassword } = body;
        if (!tenantId || (!newPassword && !newEmail)) {
          return NextResponse.json({ error: 'tenantId and credentials are required' }, { status: 400 });
        }
        
        // Find the admin user for this tenant
        const adminUser = await prisma.user.findFirst({
          where: { tenantId: tenantId, role: 'ADMIN' },
          orderBy: { createdAt: 'asc' }
        });

        const trimmedEmail = newEmail !== undefined ? String(newEmail).trim() : undefined;
        const trimmedPassword = newPassword !== undefined ? String(newPassword).trim() : undefined;

        if (trimmedEmail) {
          const emailConflict = await prisma.user.findUnique({ where: { email: trimmedEmail } });
          if (emailConflict && emailConflict.id !== adminUser?.id) {
            return NextResponse.json({ error: 'שם משתמש / אימייל זה כבר תפוס במערכת' }, { status: 400 });
          }
        }

        if (!adminUser) {
          await prisma.user.create({
            data: {
              tenantId,
              name: 'Menahel',
              email: trimmedEmail || `admin_${tenantId.slice(0, 6)}`,
              password: hashPassword(trimmedPassword || '123456'),
              role: 'ADMIN'
            }
          });
        } else {
          await prisma.user.update({
            where: { id: adminUser.id },
            data: {
              ...(trimmedEmail ? { email: trimmedEmail } : {}),
              ...(trimmedPassword ? { password: hashPassword(trimmedPassword) } : {})
            }
          });
        }
        
        return NextResponse.json({ success: true });

      case 'SAVE_PLANS':
        const { plans } = body;
        if (!Array.isArray(plans)) {
          return NextResponse.json({ error: 'Plans must be an array' }, { status: 400 });
        }
        await saveGlobalConfig({ plans });
        return NextResponse.json({ success: true, message: 'התוכניות נשמרו בהצלחה' });

      case 'SAVE_PAYMENT_CONFIG':
        const { paymentConfig } = body;
        if (!paymentConfig || typeof paymentConfig !== 'object') {
          return NextResponse.json({ error: 'Invalid payment configuration' }, { status: 400 });
        }
        await saveGlobalConfig({ paymentConfig });
        return NextResponse.json({ success: true, message: 'הגדרות סליקה נשמרו בהצלחה' });

      case 'UPDATE_TENANT':
        const { id, updates } = body;
        const cleanUpdates: any = { ...updates };
        const updatedAdminEmail = cleanUpdates.adminEmail !== undefined ? String(cleanUpdates.adminEmail).trim() : undefined;
        const updatedAdminPassword = cleanUpdates.adminPassword !== undefined ? String(cleanUpdates.adminPassword).trim() : undefined;
        delete cleanUpdates.adminEmail;
        delete cleanUpdates.adminPassword;

        if (cleanUpdates.status === 'FREE') {
          cleanUpdates.status = 'ACTIVE';
          cleanUpdates.plan = 'FREE';
          cleanUpdates.price = 0;
          cleanUpdates.subscriptionEndsAt = null;
        }
        if (cleanUpdates.subscriptionEndsAt !== undefined) {
          cleanUpdates.subscriptionEndsAt = cleanUpdates.subscriptionEndsAt ? new Date(cleanUpdates.subscriptionEndsAt) : null;
        }
        if (cleanUpdates.price !== undefined) {
          cleanUpdates.price = Number(cleanUpdates.price) || 0;
        }
        if (cleanUpdates.maxInspectors !== undefined) {
          cleanUpdates.maxInspectors = Number(cleanUpdates.maxInspectors) || 1;
        }

        // Update or create the tenant's ADMIN credentials if provided
        if (updatedAdminEmail || updatedAdminPassword) {
          const existingAdmin = await prisma.user.findFirst({
            where: { tenantId: id, role: 'ADMIN' },
            orderBy: { createdAt: 'asc' }
          });
          if (updatedAdminEmail) {
            const conflict = await prisma.user.findUnique({ where: { email: updatedAdminEmail } });
            if (conflict && conflict.id !== existingAdmin?.id) {
              return NextResponse.json({ error: 'שם משתמש / אימייל זה כבר תפוס על ידי לקוח אחר' }, { status: 400 });
            }
          }
          if (!existingAdmin) {
            await prisma.user.create({
              data: {
                tenantId: id,
                name: 'Menahel',
                email: updatedAdminEmail || `admin_${id.slice(0, 6)}`,
                password: hashPassword(updatedAdminPassword || '123456'),
                role: 'ADMIN'
              }
            });
          } else {
            await prisma.user.update({
              where: { id: existingAdmin.id },
              data: {
                ...(updatedAdminEmail ? { email: updatedAdminEmail } : {}),
                ...(updatedAdminPassword ? { password: hashPassword(updatedAdminPassword) } : {})
              }
            });
          }
        }

        const updatedTenant = await prisma.tenant.update({
          where: { id },
          data: cleanUpdates
        });
        return NextResponse.json({ success: true, tenant: updatedTenant });

      case 'DELETE_TENANT':
        const { tenantIdToDelete } = body;
        await prisma.$transaction([
          prisma.task.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.system.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.area.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.department.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.user.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.team.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.qrMapping.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.invoice.deleteMany({ where: { tenantId: tenantIdToDelete } }),
          prisma.tenant.delete({ where: { id: tenantIdToDelete } })
        ]);

        return NextResponse.json({ success: true });

      case 'UPDATE_LEAD_STATUS':
        const { leadId, status } = body;
        const updatedLead = await prisma.lead.update({
          where: { id: leadId },
          data: { status }
        });
        return NextResponse.json({ success: true, lead: updatedLead });

      case 'DELETE_LEAD':
        const { leadIdToDelete } = body;
        if (!leadIdToDelete) {
          return NextResponse.json({ error: 'Missing leadIdToDelete' }, { status: 400 });
        }
        await prisma.lead.delete({ where: { id: leadIdToDelete } });
        return NextResponse.json({ success: true });

      case 'SAVE_SUPERADMIN_SECURITY': {
        const cleanUser = body.username !== undefined ? String(body.username).trim() : undefined;
        const cleanPass = body.newPassword !== undefined ? String(body.newPassword).trim() : '';
        const cleanBot = body.recoveryTelegramBotToken !== undefined ? String(body.recoveryTelegramBotToken).trim() : undefined;
        const cleanChat = body.recoveryTelegramChatId !== undefined ? String(body.recoveryTelegramChatId).trim() : undefined;

        const patch: Record<string, any> = {};
        if (cleanUser) patch.username = cleanUser;
        if (cleanPass) {
          if (cleanPass.length < 4) {
            return NextResponse.json({ error: 'הסיסמה חייבת להכיל לפחות 4 תווים' }, { status: 400 });
          }
          patch.password = hashPassword(cleanPass);
        }
        if (cleanBot !== undefined) patch.recoveryTelegramBotToken = cleanBot;
        if (cleanChat !== undefined) patch.recoveryTelegramChatId = cleanChat;

        await updateSuperadminAuthConfig(patch);
        return NextResponse.json({ success: true });
      }

      case 'TEST_SUPERADMIN_TELEGRAM': {
        const {
          effectiveUsername,
          recoveryTelegramBotToken,
          recoveryTelegramChatId
        } = await getEffectiveSuperadminCredentials();
        const bot = String(body.recoveryTelegramBotToken || recoveryTelegramBotToken || '').trim();
        const chat = String(body.recoveryTelegramChatId || recoveryTelegramChatId || '').trim();
        if (!bot || !chat) {
          return NextResponse.json({ error: 'נא להזין Bot Token ו-Chat ID לפני הבדיקה' }, { status: 400 });
        }
        const ok = await sendTelegramMessage(
          bot,
          chat,
          `✅ *בדיקת חיבור טלגרם לסופראדמין הצליחה!*\n\n👤 שם משתמש נוכחי: \`${effectiveUsername}\`\nמעכשיו ניתן לשחזר גישה לסופראדמין ישירות ממסך הכניסה.`
        );
        return NextResponse.json({ success: ok });
      }

      case 'RUN_LOAD_TEST': {
        // Real 3 companies × 5 concurrent inspectors load test executed safely against isolated temporary tenants
        const tStart = Date.now();
        const sandboxIds: string[] = [];
        try {
          const companyCount = 3;
          const inspectorsPerCompany = 5;
          const companies = await Promise.all(
            Array.from({ length: companyCount }, (_, cIdx) =>
              prisma.tenant.create({
                data: {
                  name: `__LOAD_TEST_COMPANY_${cIdx + 1}_${Date.now()}`,
                  status: 'ACTIVE',
                  plan: 'ENTERPRISE',
                  maxInspectors: 5,
                  qrSettings: {
                    inspectorPin: '2580',
                    requireInspectorPin: true,
                    inspectorDevices: []
                  } as any
                }
              })
            )
          );
          companies.forEach((c) => sandboxIds.push(c.id));

          // Helper for atomic inspector registration under row lock
          const registerDevice = async (tId: string, deviceId: string, inspectorName: string) => {
            const t0 = Date.now();
            const res = await prisma.$transaction(async (tx) => {
              const rows = await tx.$queryRaw<Array<{ id: string; status: string; maxInspectors: number; qrSettings: any }>>`
                SELECT "id", "status", "maxInspectors", "qrSettings"
                FROM "Tenant"
                WHERE "id" = ${tId}
                FOR UPDATE
              `;
              const row = rows[0];
              const qr = (row?.qrSettings && typeof row.qrSettings === 'object') ? (row.qrSettings as any) : {};
              const devices: any[] = Array.isArray(qr.inspectorDevices) ? [...qr.inspectorDevices] : [];
              const maxAllowed = row?.maxInspectors || 5;
              const existing = devices.findIndex((d: any) => d.deviceId === deviceId);
              if (existing >= 0) {
                devices[existing] = { ...devices[existing], inspectorName, lastSeen: new Date().toISOString() };
              } else {
                if (devices.length >= maxAllowed) return { ok: false, code: 'MAX_INSPECTORS_LIMIT' };
                devices.push({ deviceId, inspectorName, addedAt: new Date().toISOString(), lastSeen: new Date().toISOString() });
              }
              await tx.tenant.update({
                where: { id: tId },
                data: { qrSettings: { ...qr, inspectorDevices: devices } as any }
              });
              return { ok: true };
            });
            return { ...res, ms: Date.now() - t0 };
          };

          // Wave 1: 15 concurrent device registrations + 3 over-limit rejections
          const wave1Start = Date.now();
          const deviceCalls: Promise<any>[] = [];
          for (const comp of companies) {
            for (let i = 1; i <= inspectorsPerCompany; i++) {
              deviceCalls.push(registerDevice(comp.id, `dev_${comp.id}_${i}`, `Inspector_${i}`));
            }
          }
          const wave1Results = await Promise.all(deviceCalls);
          const wave1Ms = Date.now() - wave1Start;

          const updatedTenants = await prisma.tenant.findMany({ where: { id: { in: sandboxIds } } });
          const registeredCounts = updatedTenants.map((t) => ((t.qrSettings as any)?.inspectorDevices || []).length);
          const overLimitResults = await Promise.all(
            companies.map((c) => registerDevice(c.id, `dev_overflow_${c.id}`, 'ExtraInspector'))
          );

          // Wave 2: 3 companies × 5 inspectors × 2 rooms (3 defects each = 90 tasks) + 15 QR tasks concurrently
          const wave2Start = Date.now();
          const defectLatencies: number[] = [];
          const wave2Ops: Promise<any>[] = [];

          for (const comp of companies) {
            for (let i = 1; i <= inspectorsPerCompany; i++) {
              for (let r = 1; r <= 2; r++) {
                wave2Ops.push((async () => {
                  const t0 = Date.now();
                  const dept = await prisma.department.create({ data: { tenantId: comp.id, name: `קומת בדיקה ${i}` } });
                  const team = await prisma.team.upsert({
                    where: { tenantId_name: { tenantId: comp.id, name: 'כללי' } },
                    update: {},
                    create: { tenantId: comp.id, name: 'כללי' }
                  });
                  await prisma.task.createMany({
                    data: [1, 2, 3].map((d) => ({
                      tenantId: comp.id,
                      departmentId: dept.id,
                      customDefectName: `בדיקת עומס חדר ${i}0${r}-${d}`,
                      room: `${i}0${r}`,
                      actionType: 'REPAIR',
                      status: 'NEW',
                      inspectorName: `Inspector_${i}`,
                      teamId: team.id
                    }))
                  });
                  defectLatencies.push(Date.now() - t0);
                })());
              }
              wave2Ops.push((async () => {
                const t0 = Date.now();
                const qrTeam = await prisma.team.upsert({
                  where: { tenantId_name: { tenantId: comp.id, name: 'QR' } },
                  update: {},
                  create: { tenantId: comp.id, name: 'QR' }
                });
                await prisma.task.create({
                  data: {
                    tenantId: comp.id,
                    customDefectName: `תקלת QR מקבילה #${i}`,
                    room: `QR-${i}00`,
                    actionType: 'REPAIR',
                    status: 'NEW',
                    inspectorName: `צוות (QR): מבקר ${i}`,
                    teamId: qrTeam.id
                  }
                });
                defectLatencies.push(Date.now() - t0);
              })());
            }
          }
          await Promise.all(wave2Ops);
          const wave2Ms = Date.now() - wave2Start;

          // Wave 3: Concurrent manager reads across all 3 companies
          const wave3Start = Date.now();
          const taskCounts = await Promise.all(
            sandboxIds.map((id) => prisma.task.count({ where: { tenantId: id } }))
          );
          const wave3Ms = Date.now() - wave3Start;

          const sortedLat = [...defectLatencies].sort((a, b) => a - b);
          const avgMs = sortedLat.length ? Math.round(sortedLat.reduce((a, b) => a + b, 0) / sortedLat.length) : 0;
          const p95Ms = sortedLat.length ? sortedLat[Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95))] : 0;
          const maxMs = sortedLat.length ? sortedLat[sortedLat.length - 1] : 0;

          return NextResponse.json({
            success: true,
            report: {
              companies: companyCount,
              inspectorsPerCompany,
              totalConcurrentInspectors: companyCount * inspectorsPerCompany,
              wave1Accepted: wave1Results.filter((r) => r.ok).length,
              registeredDevicesPerCompany: registeredCounts,
              overLimitBlocked: overLimitResults.filter((r) => r.code === 'MAX_INSPECTORS_LIMIT').length,
              wave1Ms,
              wave2TotalOperations: wave2Ops.length,
              tasksCreatedPerCompany: taskCounts,
              totalTasksCreated: taskCounts.reduce((a, b) => a + b, 0),
              wave2Ms,
              wave3Ms,
              avgOpMs: avgMs,
              p95OpMs: p95Ms,
              maxOpMs: maxMs,
              totalDurationMs: Date.now() - tStart
            }
          });
        } finally {
          // Always clean up all 3 sandbox tenants completely
          for (const id of sandboxIds) {
            try {
              await prisma.$transaction([
                prisma.task.deleteMany({ where: { tenantId: id } }),
                prisma.system.deleteMany({ where: { tenantId: id } }),
                prisma.area.deleteMany({ where: { tenantId: id } }),
                prisma.department.deleteMany({ where: { tenantId: id } }),
                prisma.user.deleteMany({ where: { tenantId: id } }),
                prisma.team.deleteMany({ where: { tenantId: id } }),
                prisma.qrMapping.deleteMany({ where: { tenantId: id } }),
                prisma.invoice.deleteMany({ where: { tenantId: id } }),
                prisma.tenant.delete({ where: { id } })
              ]);
            } catch (cleanupErr) {
              console.error('Load test cleanup error:', cleanupErr);
            }
          }
        }
      }

      default:
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
    }
  } catch (error) {
    console.error('Superadmin POST API Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
