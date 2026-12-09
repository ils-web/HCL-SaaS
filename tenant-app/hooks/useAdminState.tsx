"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import useSWR from "swr"
import { toast } from "@/components/ui/Toast"
import { format } from "date-fns"
import { type Task } from "@/components/ui/TaskCard"

const etagResponseCache = new Map<string, { etag: string; data: any }>()

const fetcher = async (url: string) => {
  const cached = etagResponseCache.get(url)
  const res = await fetch(url, {
    cache: 'no-store',
    ...(cached?.etag ? { headers: { 'If-None-Match': cached.etag } } : {})
  })
  if (res.status === 304 && cached) {
    return cached.data
  }
  if (!res.ok) {
    let errMessage = `HTTP error ${res.status}`
    try {
      const errData = await res.json()
      if (errData && errData.error) errMessage = errData.error
    } catch (_) {}
    const error: any = new Error(errMessage)
    error.status = res.status
    throw error
  }
  const data = await res.json()
  if (data && data.error && !data.tasks) {
    const error: any = new Error(data.error)
    throw error
  }
  const newEtag = res.headers.get('etag')
  if (newEtag) {
    if (etagResponseCache.size > 20) etagResponseCache.clear()
    etagResponseCache.set(url, { etag: newEtag, data })
  }
  return data
}

export function useAdminState() {
  const router = useRouter()
  const [tenantId, setTenantId] = React.useState<string | null>(null)
  
  // Offline & Sleep persistence cache
  const [cachedTasks, setCachedTasks] = React.useState<Task[]>([])

  React.useEffect(() => {
    if (tenantId) {
      try {
        const saved = localStorage.getItem(`hcl_cached_tasks_${tenantId}`)
        if (saved) {
          const parsed = JSON.parse(saved)
          if (Array.isArray(parsed) && parsed.length > 0) {
            setCachedTasks(parsed)
          }
        }
      } catch (_) {}
    }
  }, [tenantId])

  const { data: tasksData, mutate: mutateTasks, isLoading: tasksLoading } = useSWR(
    tenantId ? `/api/${tenantId}?action=getOpenTasks` : null, 
    fetcher, 
    { 
      refreshInterval: 3000,
      refreshWhenHidden: false,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      dedupingInterval: 1000,
      keepPreviousData: true,
      onErrorRetry: (error: any, key, config, revalidate, { retryCount }) => {
        // If 401 Unauthorized, session expired
        if (error?.status === 401) {
          if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
            window.location.href = '/login?expired=1'
          }
          return
        }
        if (retryCount >= 10) return
        setTimeout(() => revalidate({ retryCount }), Math.min(1000 * 2 ** retryCount, 15000))
      }
    }
  )

  // Keep localStorage cache updated without heavy base64 data URIs that could exceed 5MB quota
  React.useEffect(() => {
    if (tasksData?.tasks && Array.isArray(tasksData.tasks) && tasksData.tasks.length > 0 && tenantId) {
      try {
        const lightweightTasks = tasksData.tasks.slice(0, 150).map((t: any) => ({
          ...t,
          photo: typeof t.photo === 'string' && t.photo.startsWith('data:') ? '' : t.photo,
          afterPhoto: typeof t.afterPhoto === 'string' && t.afterPhoto.startsWith('data:') ? '' : t.afterPhoto
        }))
        localStorage.setItem(`hcl_cached_tasks_${tenantId}`, JSON.stringify(lightweightTasks))
      } catch (_) {}
    }
  }, [tasksData, tenantId])
  
  const tasks: Task[] = (tasksData?.tasks && Array.isArray(tasksData.tasks)) 
    ? tasksData.tasks 
    : (cachedTasks.length > 0 ? cachedTasks : [])

  // Notify on new QR tasks
  const prevTasksCountRef = React.useRef<number>(0)
  React.useEffect(() => {
    if (tasks.length > 0) {
      if (prevTasksCountRef.current > 0 && tasks.length > prevTasksCountRef.current) {
        const newQr = tasks.find(t => t.isQr && (t.status === "פתוח" || t.status === "NEW" || t.status === "בעבודה"));
        if (newQr) {
          toast(`🚨 התקבלה קריאת QR חדשה מהשטח! (${newQr.defect} - ${newQr.room})${newQr.worker ? ` [נותב ל-${newQr.worker}]` : ""}`, "info");
        }
      }
      prevTasksCountRef.current = tasks.length;
    }
  }, [tasks])

  const setTasks = (newTasks: Task[] | ((prev: Task[]) => Task[])) => {
    if (typeof newTasks === 'function') {
      mutateTasks((currentData: any) => ({ ...currentData, tasks: newTasks(currentData?.tasks || []) }), false);
    } else {
      mutateTasks({ tasks: newTasks }, false);
    }
  }

  const [workers, setWorkers] = React.useState<{id:string, name:string, teamId?:string, isQrDuty?:boolean}[]>([])
  const [categories, setCategories] = React.useState<any>(null)
  const [departments, setDepartments] = React.useState<string[]>([])
  const [systemTeams, setSystemTeams] = React.useState<Record<string, string>>({})
  const [teams, setTeams] = React.useState<any[]>([])
  const [loadingLocal, setLoadingLocal] = React.useState(true)
  const [qrSettings, setQrSettings] = React.useState<any>({ mode: '24/7', start: '08:00', end: '17:00' })
  const [maxInspectors, setMaxInspectors] = React.useState<number>(1)
  const loading = loadingLocal || tasksLoading
  
  // Modals & Print
  const [printModalOpen, setPrintModalOpen] = React.useState(false)
  const [printLang, setPrintLang] = React.useState("he")
  const [printWorker, setPrintWorker] = React.useState("")
  const [printMode, setPrintMode] = React.useState<"print" | "app">("print")
  const [isOutputProcessing, setIsOutputProcessing] = React.useState(false)
  
  // Print State for Reports
  const [printDocumentData, setPrintDocumentData] = React.useState<{title: string, data: any[], type: 'manager' | 'reports'} | null>(null);
  const [printCardsData, setPrintCardsData] = React.useState<any[] | null>(null);

  // Custom Modals
  const [confirmModalData, setConfirmModalData] = React.useState<{
    isOpen: boolean
    title: string
    variant?: "danger" | "warning" | "primary"
    confirmLabel?: string
    onConfirm: () => void
  }>({ isOpen: false, title: "", variant: "primary", onConfirm: () => {} });
  const [promptModalData, setPromptModalData] = React.useState<{
    isOpen: boolean
    title: string
    value: string
    onConfirm: (val: string) => void
  }>({ isOpen: false, title: "", value: "", onConfirm: () => {} });
  const [reportsModalOpen, setReportsModalOpen] = React.useState(false);
  const [reportsStart, setReportsStart] = React.useState("");
  const [reportsEnd, setReportsEnd] = React.useState("");

  const { data: reportsSwrData, mutate: mutateReports, isLoading: isReportsLoading } = useSWR(
    (reportsModalOpen && reportsStart && reportsEnd && tenantId) 
      ? `/api/${tenantId}?action=getReports&startDate=${reportsStart}&endDate=${reportsEnd}` 
      : null, 
    fetcher
  );
  const reportsData = reportsSwrData?.tasks || [];
  const setReportsData = (d: any) => {};

  const confirmAction = React.useCallback((
    title: string,
    onConfirm: () => void,
    options?: { variant?: "danger" | "warning" | "primary"; confirmLabel?: string }
  ) => {
    setConfirmModalData({
      isOpen: true,
      title,
      variant: options?.variant || "primary",
      confirmLabel: options?.confirmLabel,
      onConfirm
    });
  }, []);

  const promptAction = React.useCallback((
    title: string,
    onConfirm: (val: string) => void,
    initialValue = ""
  ) => {
    setPromptModalData({ isOpen: true, title, value: initialValue, onConfirm });
  }, []);

  const loadReports = async () => {
    if (!reportsStart || !reportsEnd) return toast("יש לבחור תאריכים", "error");
    mutateReports();
  };

  const handlePrintReports = () => {
    setPrintDocumentData({ title: `דוח פחת / חריגים (${reportsStart || 'הכל'} עד ${reportsEnd || 'הכל'})`, data: reportsData, type: 'reports' });
    setTimeout(() => {
      window.print();
      setPrintDocumentData(null);
    }, 500);
  };

  const handleManagerReportPrint = () => {
    const selDate = filterDate ? format(filterDate, "dd/MM/yyyy") : 'כל התאריכים';
    const selDept = filterDept === 'ALL' || !filterDept ? 'כל המחלקות' : filterDept;
    setPrintDocumentData({ title: `דוח מנהל - ${selDept} (${selDate})`, data: filtered, type: 'manager' });
    setTimeout(() => {
      window.print();
      setPrintDocumentData(null);
    }, 500);
  };

  const [qrModalOpen, setQrModalOpen] = React.useState(false)
  const [workerQrModalOpen, setWorkerQrModalOpen] = React.useState(false)
  const [configModalOpen, setConfigModalOpen] = React.useState(false)
  const [teamsModalOpen, setTeamsModalOpen] = React.useState(false)
  const [workersModalOpen, setWorkersModalOpen] = React.useState(false)
  const [tenantName, setTenantName] = React.useState("מוסד לבדיקה")
  const [tenantStatus, setTenantStatus] = React.useState("ACTIVE")
  const [plan, setPlan] = React.useState("BASIC")
  const [price, setPrice] = React.useState(0)
  const [subscriptionEndsAt, setSubscriptionEndsAt] = React.useState<string | null>(null)
  const [plans, setPlans] = React.useState<any[]>([])
  const [subscriptionModalOpen, setSubscriptionModalOpen] = React.useState(false)
  const [createTaskModalOpen, setCreateTaskModalOpen] = React.useState(false)
  const [reworkModalTask, setReworkModalTask] = React.useState<Task | null>(null)
  
  // Integrations State
  const [integrationsModalOpen, setIntegrationsModalOpen] = React.useState(false)
  const [telegramBotToken, setTelegramBotToken] = React.useState("")
  const [telegramChatId, setTelegramChatId] = React.useState("")
  const [whatsappInstance, setWhatsappInstance] = React.useState("")
  const [whatsappToken, setWhatsappToken] = React.useState("")

  // Track if any operational modal is open so window-switch / focus never overwrites unsaved inputs
  const isAnyModalOpenRef = React.useRef(false)
  isAnyModalOpenRef.current = Boolean(
    printModalOpen ||
    workerQrModalOpen ||
    qrModalOpen ||
    workersModalOpen ||
    teamsModalOpen ||
    configModalOpen ||
    integrationsModalOpen ||
    reportsModalOpen ||
    subscriptionModalOpen ||
    createTaskModalOpen ||
    reworkModalTask ||
    promptModalData.isOpen ||
    confirmModalData.isOpen
  )
  
  // Filters
  const [currentTab, setCurrentTab] = React.useState("ALL")
  const [filterDept, setFilterDept] = React.useState("ALL")
  const [searchQuery, setSearchQuery] = React.useState("")
  const [filterDate, setFilterDate] = React.useState<Date | undefined>(undefined)
  const [filterOverdueOnly, setFilterOverdueOnly] = React.useState(false)
  // View Mode
  const [viewMode, setViewMode] = React.useState<"cards" | "table">("cards")
  
  // Selection
  const [selectedTasks, setSelectedTasks] = React.useState<Set<string>>(new Set())

  // Clear selections when any filter changes
  React.useEffect(() => {
    setSelectedTasks(new Set())
  }, [currentTab, filterDept, filterDate, searchQuery])

  const workerStats = React.useMemo(() => {
    const stats: Record<string, { total: number, done: number }> = {}
    tasks.forEach(t => {
      const w = t.worker || "ללא שיוך"
      if (!stats[w]) stats[w] = { total: 0, done: 0 }
      stats[w].total++
      if (t.status === "בוצע" || t.status === "הושלם") stats[w].done++
    })
    return Object.entries(stats).map(([w, s]) => {
      const isDuty = workers.some(wk => wk.name === w && wk.isQrDuty)
      return (
        <div key={w} className="flex justify-between text-sm items-center border-b border-gray-100 pb-1">
          <span className="font-semibold text-indigo-900 flex items-center gap-1.5">
            {w}
            {isDuty && (
              <span className="bg-purple-600 text-white text-[10px] font-black px-1.5 py-0.5 rounded shadow-xs" title="אחראי קריאות QR בצוות">
                ⚡ QR
              </span>
            )}
          </span>
          <span className="bg-indigo-100 text-indigo-700 px-2 rounded-full text-xs font-bold">{s.done}/{s.total}</span>
        </div>
      )
    })
  }, [tasks, workers])

  const warningStats = React.useMemo(() => {
    let notStarted = 0;
    let over48h = 0;
    const now = new Date();

    tasks.forEach(t => {
      if (t.status === "פתוח" || t.status === "ממתין") {
        notStarted++;
      }
      
      if (t.status === "בעבודה" && t.dateStr && t.dateStr.includes("/")) {
        const p = t.dateStr.split(" ")[0].split("/");
        const tm = t.dateStr.split(" ")[1] ? t.dateStr.split(" ")[1].split(":") : ["00", "00"];
        const taskDate = new Date(
          parseInt(p[2]), 
          parseInt(p[1]) - 1, 
          parseInt(p[0]), 
          parseInt(tm[0]), 
          parseInt(tm[1])
        );
        const diffMs = now.getTime() - taskDate.getTime();
        const diffHours = diffMs / (1000 * 60 * 60);
        if (diffHours > 48) {
          over48h++;
        }
      }
    });

    const items = [];
    if (notStarted > 0) {
      items.push(
        <div key="not-started" className="flex justify-between text-rose-600 font-bold">
          <span>טרם יצאו לעבודה:</span>
          <span>{notStarted}</span>
        </div>
      );
    }
    if (over48h > 0) {
      items.push(
        <div key="over-48h" className="space-y-2">
          <button
            type="button"
            onClick={() => {
              const next = !filterOverdueOnly;
              setFilterOverdueOnly(next);
              if (next) {
                setCurrentTab("ALL");
                setFilterDept("ALL");
                setFilterDate(undefined);
                setSearchQuery("");
              }
            }}
            className={`w-full flex justify-between items-center px-2 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
              filterOverdueOnly
                ? "bg-amber-600 text-white shadow-sm"
                : "text-amber-700 hover:bg-amber-100/80"
            }`}
            title="לחץ להצגת כל המשימות שבטיפול מעל 48 שעות"
          >
            <span>בטיפול מעל 48 שעות:</span>
            <span className="underline">{over48h}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              confirmAction(
                `האם לסגור את כל ${over48h} המשימות שנמצאות בטיפול מעל 48 שעות ולהפסיק התראות טלגרם עבורן?`,
                async () => {
                  if (!tenantId) return;
                  try {
                    const res = await fetch(`/api/${tenantId}`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "CLOSE_OVERDUE_TASKS" })
                    });
                    const out = await res.json();
                    if (out.status === "success") {
                      setFilterOverdueOnly(false);
                      toast(`נסגרו ${out.closedCount ?? over48h} משימות ישנות (>48 שעות)`, "success");
                      mutateTasks();
                    } else {
                      toast(out.error || "שגיאה בסגירת חריגים", "error");
                    }
                  } catch (e) {
                    toast("שגיאת תקשורת", "error");
                  }
                },
                { variant: "danger", confirmLabel: "סגור את כל החריגים" }
              );
            }}
            className="w-full text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg py-1 px-2 transition-colors flex items-center justify-center gap-1"
          >
            <i className="fas fa-broom"></i>
            <span>סגור חריגים ישנים (&gt;48h)</span>
          </button>
        </div>
      );
    }
    if (items.length === 0) items.push(<div key="all-good" className="text-emerald-500 font-bold text-center">אין חריגות, עבודה מעולה!</div>);

    return items;
  }, [tasks, filterOverdueOnly, tenantId, confirmAction, mutateTasks]);

  // Load data
  const loadTasks = React.useCallback(async (overrideTenantId?: string) => {
    let tId: string | null = overrideTenantId || null
    
    if (!tId && typeof window !== 'undefined') {
      const paramTenantId = new URLSearchParams(window.location.search).get("tenantId")
      if (paramTenantId) {
        tId = paramTenantId
        localStorage.setItem("hcl_tenantId", paramTenantId)
      } else {
        tId = localStorage.getItem("hcl_tenantId")
      }
    }
    
    if (!tId) {
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.href = '/login'
        return
      }
    }

    setTenantId(tId)
    if (!tId) return

    setLoadingLocal(true)

    try {
      etagResponseCache.delete(`/api/${tId}?action=getOpenTasks`)
      mutateTasks()
      // Load settings
      const settingsRes = await fetch(`/api/${tId}?action=getSettings`, { cache: 'no-store' })
      const settingsData = await settingsRes.json()
      if (settingsData.workers) {
        setWorkers(settingsData.workers)
      }
      if (settingsData.categories) setCategories(settingsData.categories)
      if (settingsData.departments) setDepartments(settingsData.departments)
      if (settingsData.systemTeams) setSystemTeams(settingsData.systemTeams)
      if (settingsData.teamsData) setTeams(settingsData.teamsData)
      if (settingsData.tenantName) setTenantName(settingsData.tenantName)
      if (settingsData.tenantStatus) setTenantStatus(settingsData.tenantStatus)
      if (settingsData.plan) setPlan(settingsData.plan)
      if (settingsData.price !== undefined) setPrice(settingsData.price)
      if (settingsData.maxInspectors !== undefined) setMaxInspectors(settingsData.maxInspectors)
      if (settingsData.subscriptionEndsAt !== undefined) setSubscriptionEndsAt(settingsData.subscriptionEndsAt)
      if (settingsData.plans) setPlans(settingsData.plans)
      
      if (settingsData.telegramBotToken !== undefined) setTelegramBotToken(settingsData.telegramBotToken)
      if (settingsData.telegramChatId !== undefined) setTelegramChatId(settingsData.telegramChatId)
      if (settingsData.whatsappInstance !== undefined) setWhatsappInstance(settingsData.whatsappInstance)
      if (settingsData.whatsappToken !== undefined) setWhatsappToken(settingsData.whatsappToken)
      if (settingsData.qrSettings) setQrSettings(settingsData.qrSettings)
      
      // Departments are populated from both DB departments and active tasks.
    } catch (e) {
      console.error(e)
      toast("שגיאת תקשורת", "error")
    } finally {
      setLoadingLocal(false)
    }
  }, [])

  React.useEffect(() => {
    loadTasks()
    // Trigger the 48-hour rule check
    fetch("/api/cron").catch(() => {})

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        mutateTasks()
        // Never overwrite unsaved form inputs if any modal is open
        if (!isAnyModalOpenRef.current) {
          loadTasks()
        }
      }
    }
    const handleOnline = () => {
      mutateTasks()
      if (!isAnyModalOpenRef.current) {
        loadTasks()
      }
    }
    window.addEventListener('visibilitychange', handleResume)
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('visibilitychange', handleResume)
      window.removeEventListener('online', handleOnline)
    }
  }, [loadTasks, mutateTasks])

  const activeTabs = React.useMemo(() => Array.from(new Set([
    ...teams.map((t: any) => t.name),
    ...tasks.map(t => t.sheet)
  ].filter(Boolean))), [teams, tasks])

  React.useEffect(() => {
    if (currentTab !== "ALL" && !activeTabs.includes(currentTab) && activeTabs.length > 0) {
      setCurrentTab("ALL")
    }
  }, [currentTab, activeTabs])

  const activeDepts = React.useMemo(() => Array.from(new Set([
    ...departments,
    ...tasks.map(t => t.dept)
  ].filter(d => d && d !== 'QR'))), [departments, tasks])

  // Compute task dates for calendar dots
  const taskDates = React.useMemo(() => {
    const set = new Set<string>()
    tasks.forEach(t => {
      if (t.dateStr && t.dateStr.includes("/")) {
        const p = t.dateStr.split(" ")[0].split("/")
        if (p.length >= 3) {
          set.add(`${p[2]}-${p[1].padStart(2, "0")}-${p[0].padStart(2, "0")}`)
        }
      }
    })
    return set
  }, [tasks])

  const filtered = React.useMemo(() => {
    let list = tasks.filter(t => t.status !== "סגור")
    if (filterOverdueOnly) {
      const nowMs = Date.now()
      list = list.filter(t => {
        if (t.status !== "בעבודה") return false
        if (t.timestamp) return (nowMs - t.timestamp) > 48 * 60 * 60 * 1000
        if (t.dateStr && t.dateStr.includes("/")) {
          const p = t.dateStr.split(" ")[0].split("/")
          const tm = t.dateStr.split(" ")[1] ? t.dateStr.split(" ")[1].split(":") : ["00", "00"]
          const d = new Date(parseInt(p[2]), parseInt(p[1]) - 1, parseInt(p[0]), parseInt(tm[0]), parseInt(tm[1]))
          return (nowMs - d.getTime()) > 48 * 60 * 60 * 1000
        }
        return false
      })
    }
    if (currentTab !== "ALL") {
      list = list.filter(t => currentTab === "QR" ? (t.sheet === "QR" || t.isQr) : t.sheet === currentTab)
    }
    if (filterDept !== "ALL") {
      list = list.filter(t => t.dept === filterDept)
    }
    if (filterDate) {
      const filterIso = format(filterDate, "yyyy-MM-dd")
      list = list.filter(t => {
        if (!t.dateStr || !t.dateStr.includes("/")) return false
        const p = t.dateStr.split(" ")[0].split("/")
        if (p.length < 3) return false
        const taskIso = `${p[2]}-${p[1].padStart(2, "0")}-${p[0].padStart(2, "0")}`
        return taskIso === filterIso
      })
    }
    if (searchQuery) {
      const sq = searchQuery.toLowerCase()
      list = list.filter(t => 
        (t.room && t.room.toLowerCase().includes(sq)) || 
        (t.defect && t.defect.toLowerCase().includes(sq)) || 
        (t.comment && t.comment.toLowerCase().includes(sq)) ||
        (t.dept && t.dept.toLowerCase().includes(sq)) ||
        (t.worker && t.worker.toLowerCase().includes(sq))
      )
    }

    // Sort: QR tasks ALWAYS at the top!
    return [...list].sort((a, b) => {
      const aIsQr = (a.isQr || a.sheet === "QR" || a.dept === "QR" || a.defect.includes("דיווח") || a.defect.includes("תקלה חדשה") || a.inspector.includes("(QR)") || a.inspector.includes("צוות")) ? 1 : 0;
      const bIsQr = (b.isQr || b.sheet === "QR" || b.dept === "QR" || b.defect.includes("דיווח") || b.defect.includes("תקלה חדשה") || b.inspector.includes("(QR)") || b.inspector.includes("צוות")) ? 1 : 0;
      
      // 1. QR tasks ALWAYS first
      if (bIsQr !== aIsQr) {
        return bIsQr - aIsQr;
      }
      
      // 2. Uncompleted before completed
      const aDone = (a.status === "הושלם" || a.status === "סגור") ? 1 : 0;
      const bDone = (b.status === "הושלם" || b.status === "סגור") ? 1 : 0;
      if (aDone !== bDone) {
        return aDone - bDone;
      }
      
      // 3. Newest first (descending timestamp)
      return (b.timestamp || 0) - (a.timestamp || 0);
    })
  }, [tasks, currentTab, filterDept, filterDate, searchQuery, filterOverdueOnly])

  // Handlers
  const handleToggleCheck = (id: string) => {
    const newSet = new Set(selectedTasks)
    if (newSet.has(id)) newSet.delete(id)
    else newSet.add(id)
    setSelectedTasks(newSet)
  }

  const handleSelectAll = () => {
    const allFilteredIds = filtered.map(t => t.id);
    const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedTasks.has(id));
    
    const newSet = new Set(selectedTasks);
    if (allSelected) {
      // Deselect all visible
      allFilteredIds.forEach(id => newSet.delete(id));
    } else {
      // Select all visible
      allFilteredIds.forEach(id => newSet.add(id));
    }
    setSelectedTasks(newSet);
  }

  const handleAction = async (id: string, actionType: string, bodyData: any = {}) => {
    const tId = tenantId || localStorage.getItem("hcl_tenantId") || new URLSearchParams(window.location.search).get("tenantId")
    if (!tId) return

    // Optimistic Update
    if (actionType === "CLOSE_TASK") {
       const ids = bodyData.tasks ? bodyData.tasks.map((t:any)=>t.id) : [id];
       setTasks((prev: Task[]) => prev.map((t:any) => ids.includes(t.id) ? { ...t, status: "סגור" } : t));
    } else if (actionType === "UNMARK_PRINTED") {
       const ids = bodyData.tasks ? bodyData.tasks.map((t:any)=>t.id) : [id];
       setTasks((prev: Task[]) => prev.map((t:any) => ids.includes(t.id) ? { ...t, status: "פתוח", worker: null, isSentToApp: false } : t));
    } else if (actionType === "MOVE_TASK") {
       setTasks((prev: Task[]) => prev.map((t:any) => t.id === id ? { ...t, sheet: bodyData.teamName, team: bodyData.teamName } : t));
    } else if (actionType === "EDIT_DEFECT") {
       setTasks((prev: Task[]) => prev.map((t:any) => t.id === id ? { ...t, comment: bodyData.newDefect, notes: bodyData.newDefect } : t));
    }

    try {
      const res = await fetch(`/api/${tId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: actionType, taskId: id, ...bodyData })
      })
      const data = await res.json()
      if (data.tenantId) setTenantId(data.tenantId)
      if (data.status === "success") {
        if (data.teams) setTeams(data.teams)
        if (data.tasks) setTasks(data.tasks)
        mutateTasks()
      } else {
        toast(data.message || "שגיאה", "error")
        mutateTasks() // Rollback optimistic update
      }
    } catch (e) {
      console.error(e)
      mutateTasks() // Rollback optimistic update
    }
  }

  const handleTeamChange = async (id: string, teamName: string) => {
    setTasks((prev: Task[]) => prev.map((t: any) => t.id === id ? { ...t, sheet: teamName, team: teamName } : t));
    await handleAction(id, "MOVE_TASK", { teamName });
  }

  const handleEditDefect = async (id: string) => {
    const target = tasks.find(t => t.id === id);
    promptAction(
      "ערוך הערה ופירוט התקלה:",
      async (newVal) => {
        if (newVal !== null) {
          await handleAction(id, "EDIT_DEFECT", { newDefect: newVal.trim() })
        }
      },
      target?.comment || ""
    );
  }
    const handleApprove = (id: string) => handleAction(id, "CLOSE_TASK", { id })
    const handleDelete = (id: string) => {
      confirmAction(
        "האם אתה בטוח שברצונך למחוק משימה זו לצמיתות?",
        () => {
          handleAction(id, "DELETE_TASK", { taskId: id });
        },
        { variant: "danger", confirmLabel: "מחק משימה" }
      );
    }
    const handleReturnToOpen = (id: string) => {
      const targetTask = tasks.find(t => t.id === id)
      if (targetTask) {
        setReworkModalTask(targetTask)
      } else {
        handleAction(id, "UNMARK_PRINTED", { tasks: [{ id }] })
      }
    }
  const handleReturnToOpenMass = () => {
    if (selectedTasks.size === 0) return toast("לא נבחרו משימות", "error")
    confirmAction("להחזיר את כל המשימות הנבחרות לסטטוס פתוח?", () => {
      handleAction("", "UNMARK_PRINTED", { tasks: Array.from(selectedTasks).map(id => ({id})) })
      setSelectedTasks(new Set())
    });
  }
  const handleCloseMass = () => {
    if (selectedTasks.size === 0) return toast("לא נבחרו משימות", "error")
    confirmAction("האם לסגור את המשימות הנבחרות?", () => {
      handleAction("", "CLOSE_TASK", { tasks: Array.from(selectedTasks).map(id => ({id})) })
      setSelectedTasks(new Set())
    });
  }
  
  const saveQrSettings = async (newSettings: any) => {
    if (!tenantId) return
    try {
      const res = await fetch(`/api/${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SAVE_QR_SETTINGS", qrSettings: newSettings })
      })
      const data = await res.json()
      if (data.status === "success") {
        toast("הגדרות פעילות QR נשמרו בהצלחה", "success")
        setQrSettings(data.qrSettings || newSettings)
      } else {
        toast("שגיאה בשמירת הגדרות", "error")
      }
    } catch (e) {
      toast("שגיאת תקשורת", "error")
    }
  }

  const handlePrintSelected = () => {
    let effectiveSelection = selectedTasks;
    if (effectiveSelection.size === 0) {
      const openFiltered = filtered.filter(t => t.status === "פתוח");
      if (openFiltered.length > 0) {
        effectiveSelection = new Set(openFiltered.map(t => t.id));
        setSelectedTasks(effectiveSelection);
      } else {
        return toast("לא נבחרו משימות פתוחות להדפסה", "error");
      }
    }
    setPrintMode("print")
    setPrintModalOpen(true)
  }
  
  const handleSendToApp = () => {
    let effectiveSelection = selectedTasks;
    if (effectiveSelection.size === 0) {
      const openFiltered = filtered.filter(t => t.status === "פתוח");
      if (openFiltered.length > 0) {
        effectiveSelection = new Set(openFiltered.map(t => t.id));
        setSelectedTasks(effectiveSelection);
      } else {
        return toast("לא נבחרו משימות פתוחות לשליחה", "error");
      }
    }
    setPrintMode("app")
    setPrintModalOpen(true)
  }

  const executeOutputSequence = async (eOrSkip?: React.MouseEvent | boolean) => {
    const skipConfirmation = typeof eOrSkip === "boolean" ? eOrSkip : false;
    if (!tenantId || isOutputProcessing) return
    
    let allSelectedList = tasks.filter(t => selectedTasks.has(t.id))
    
    // Strict Brigade and Department Isolation:
    if (currentTab !== "ALL") {
      allSelectedList = allSelectedList.filter(t => t.sheet === currentTab)
    }
    if (filterDept !== "ALL") {
      allSelectedList = allSelectedList.filter(t => t.dept === filterDept || (t as any).department === filterDept)
    }
    
    // Only 'פתוח' (NEW) tasks should be marked in-progress or assigned to worker app.
    const validToUpdate = allSelectedList.filter(t => t.status === "פתוח")
    
    if (allSelectedList.length > validToUpdate.length && !skipConfirmation) {
      confirmAction("שים לב! בחרת משימות שכבר נמצאות בטיפול. הן לא יודפסו שוב ולא ישלחו לאפליקציה. האם להמשיך עם שאר המשימות (או לבטל)?", () => {
        executeOutputSequence(true);
      });
      return;
    }

    if (validToUpdate.length === 0) {
      toast("אין משימות חדשות להפקה בצוות/מחלקה זו", "error")
      setPrintModalOpen(false)
      return
    }

    setIsOutputProcessing(true)

    const taskIds = validToUpdate.map(t => t.id)
    const tasksToUpdate = validToUpdate.map(t => ({ id: t.id }))
    
    try {
      if (printMode === "app") {
        // Instant optimistic update to "in progress"
        setTasks((prev: Task[]) => prev.map(t => taskIds.includes(t.id) ? { ...t, status: "בעבודה", worker: printWorker || t.worker, isSentToApp: true } : t));
        setSelectedTasks(new Set());
        setPrintModalOpen(false);

        const res = await fetch(`/api/${tenantId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "SEND_TO_APP", taskIds: taskIds, workerName: printWorker })
        })
        const data = await res.json()
        if (data.status === "success") {
          toast("נשלח בהצלחה לאפליקציית עובד", "success");
          mutateTasks();
        } else {
          toast(data.message || "שגיאה בשליחה לאפליקציה", "error");
          mutateTasks();
        }
      } else {
        // Instant optimistic update to "in progress"
        setTasks((prev: Task[]) => prev.map(t => taskIds.includes(t.id) ? { ...t, status: "בעבודה", worker: printWorker || t.worker, isSentToApp: false } : t));
        setSelectedTasks(new Set());

        const res = await fetch(`/api/${tenantId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "MARK_PRINTED", tasks: tasksToUpdate, worker: printWorker })
        })
        const data = await res.json()
        if (data.status === "success") {
          mutateTasks();
          
          let finalSelectedList = [...validToUpdate];
          
          if (printLang !== 'he') {
             try {
               const trRes = await fetch(`/api/${tenantId}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ action: "TRANSLATE_TASKS", targetLang: printLang, tasks: validToUpdate.map(t => ({ id: t.id, defect: t.defect, comment: t.comment, actT: t.actionType === 1 ? 'החלפה' : 'תיקון' })) })
               });
               const trData = await trRes.json();
               if (trData.status === 'success' && trData.translations) {
                   finalSelectedList = validToUpdate.map(t => {
                       const trItem = trData.translations.find((x:any) => x.id === t.id);
                       if (trItem) {
                           return { ...t, defect: trItem.defect, comment: trItem.comment, actionStrOverride: trItem.actT, translatedLabels: trItem.labels };
                       }
                       return t;
                   });
               }
             } catch(e) {
               console.error("Translation failed", e);
             }
          }
          
          // Prepare print layout
          const printNowStr = new Date().toLocaleString('en-GB')
          
          let targetBrigadeName = 'Unknown';
          if (printWorker) {
            const wObj = workers.find((w: any) => w.name === printWorker);
            if (wObj && wObj.teamId) {
              const tObj = teams.find((t: any) => t.id === wObj.teamId);
              if (tObj) targetBrigadeName = tObj.name;
            }
          }
          
          // Group by sheet (brigade) and department
          const groupedBySheetAndDept = finalSelectedList.reduce((acc: Record<string, any[]>, t) => {
            const sheet = targetBrigadeName !== 'Unknown' ? targetBrigadeName : (t.sheet || 'Unknown');
            const dept = (t as any).department || t.dept || 'Unknown';
            const key = `${sheet}___${dept}`;
            if (!acc[key]) acc[key] = [];
            acc[key].push(t);
            return acc;
          }, {});
          
          // chunk the tasks into pages of 4, keeping sheet and departments separate
          let pages: any[] = [];
          Object.keys(groupedBySheetAndDept).forEach(key => {
            const deptTasks = groupedBySheetAndDept[key];
            const [sheet, dept] = key.split('___');
            for(let i=0; i<deptTasks.length; i+=4) {
               pages.push({
                 id: `${key}-${i}`,
                 tasks: deptTasks.slice(i, i+4),
                 printedTime: printNowStr,
                 tabName: sheet
               });
            }
          });
          setPrintCardsData(pages)
          setPrintModalOpen(false)
          
          setTimeout(() => {
            window.print()
            setTimeout(() => setPrintCardsData(null), 1000)
          }, 300)
        } else {
          toast(data.message || "שגיאה בהפקת הדפסה", "error")
        }
      }
    } catch (err) {
      console.error(err)
      toast("שגיאת תקשורת", "error")
    } finally {
      setIsOutputProcessing(false)
    }
  }

  

  const exportTasksToCSV = async () => {
    try {
      const tId = tenantId || localStorage.getItem("hcl_tenantId") || new URLSearchParams(window.location.search).get("tenantId");
      if (!tId) return;
      
      const res = await fetch(`/api/${tId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "GET_ALL_TASKS" })
      });
      const data = await res.json();
      if (data.tasks && data.tasks.length > 0) {
        const headers = ["מזהה", "צוות", "מחלקה", "חדר", "מערכת / תקלה", "סטטוס", "עובד מטפל", "בודק / מדווח", "תאריך דיווח", "הערות"];
        const rows = data.tasks.map((t: any) => [
          t.id, 
          t.sheet || '', 
          t.dept || t.department || '', 
          t.room || '', 
          t.defect || t.system || '', 
          t.status || '', 
          t.worker || '', 
          t.inspector || '', 
          t.dateStr || '', 
          (t.comment || t.notes || '').replace(/"/g, '""')
        ]);
        
        const csvContent = "\uFEFF" + [
          headers.join(","),
          ...rows.map((row: any[]) => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","))
        ].join("\n");
        
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `HCL_tasks_export_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast("קובץ הנתונים יוצא בהצלחה (CSV)", "success");
      } else {
        toast("אין משימות לייצוא", "error");
      }
    } catch (err) {
      console.error(err);
      toast("שגיאה בייצוא נתונים", "error");
    }
  };

  const handleCleanupTasks = async (days: number) => {
    confirmAction(
      `האם אתה בטוח שברצונך למחוק משימות סגורות הישנות מ-${days} ימים? פעולה זו אינה ניתנת לביטול!`,
      async () => {
        try {
          const tId = tenantId || localStorage.getItem("hcl_tenantId") || new URLSearchParams(window.location.search).get("tenantId");
          if (!tId) return;
          
          const res = await fetch(`/api/${tId}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "CLEANUP_TASKS", days })
          });
          const data = await res.json();
          if (data.status === 'success') {
            toast(`נמחקו ${data.deletedCount} משימות ישנות`, "success");
            loadTasks();
          } else {
            toast("שגיאה במחיקת משימות", "error");
          }
        } catch (err) {
          console.error(err);
          toast("שגיאה בשרת", "error");
        }
      },
      { variant: "danger", confirmLabel: "מחק לצמיתות" }
    );
  };

  return {
    router, tasks, setTasks, workers, setWorkers, categories, setCategories,
    systemTeams, setSystemTeams, teams, setTeams, loading: loadingLocal, setLoading: setLoadingLocal, tenantId, setTenantId,
    printModalOpen, setPrintModalOpen, printLang, setPrintLang, printWorker, setPrintWorker, printMode, setPrintMode,
    isOutputProcessing, setIsOutputProcessing,
    printDocumentData, setPrintDocumentData, printCardsData, setPrintCardsData,
    confirmModalData, setConfirmModalData, promptModalData, setPromptModalData,
    reportsModalOpen, setReportsModalOpen, reportsData, setReportsData,
    reportsStart, setReportsStart, reportsEnd, setReportsEnd, isReportsLoading,
    qrModalOpen, setQrModalOpen, workerQrModalOpen, setWorkerQrModalOpen,
    configModalOpen, setConfigModalOpen, teamsModalOpen, setTeamsModalOpen,
    workersModalOpen, setWorkersModalOpen, tenantName, setTenantName,
    integrationsModalOpen, setIntegrationsModalOpen, telegramBotToken, setTelegramBotToken,
    telegramChatId, setTelegramChatId, whatsappInstance, setWhatsappInstance, whatsappToken, setWhatsappToken,
    currentTab, setCurrentTab, filterDept, setFilterDept, searchQuery, setSearchQuery, filterDate, setFilterDate,
    viewMode, setViewMode, selectedTasks, setSelectedTasks,
    workerStats, warningStats, activeTabs, activeDepts, taskDates, filtered,
    confirmAction, promptAction, loadReports, handlePrintReports, handleManagerReportPrint, loadTasks,
    handleToggleCheck, handleSelectAll, handleAction, handleTeamChange, handleEditDefect,
    handleApprove, handleDelete, handleReturnToOpen, handleReturnToOpenMass, handleCloseMass,
    handlePrintSelected, handleSendToApp, executeOutputSequence,
    qrSettings, setQrSettings, saveQrSettings, maxInspectors,
    exportTasksToCSV, handleCleanupTasks,
    tenantStatus, setTenantStatus, plan, setPlan, price, setPrice,
    subscriptionEndsAt, setSubscriptionEndsAt, plans, setPlans,
    subscriptionModalOpen, setSubscriptionModalOpen,
    createTaskModalOpen, setCreateTaskModalOpen,
    reworkModalTask, setReworkModalTask
  }
}
