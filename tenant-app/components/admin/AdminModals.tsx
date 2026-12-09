"use client"

import * as React from "react"
import { Modal } from "@/components/ui/Modal"
import { Select } from "@/components/ui/Select"
import { Button } from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { DatePicker } from "@/components/ui/DatePicker"
import { toast } from "@/components/ui/Toast"
import { format } from "date-fns"

const printHtmlInIframe = (htmlContent: string) => {
  let iframe = document.getElementById('print-iframe') as HTMLIFrameElement;
  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'print-iframe';
    iframe.style.position = 'absolute';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);
  }
  
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(htmlContent + `
      <script>
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 200);
        };
      </script>
    `);
    doc.close();
  }
};

interface AdminModalsProps {
  tenantId: string | null
  tenantName: string
  tasks: any[]
  teams: any[]
  setTeams: (val: any[]) => void
  workers: any[]
  setWorkers: (val: any[]) => void
  categories: any
  setCategories: (val: any) => void
  systemTeams: any
  setSystemTeams: (val: any) => void
  loadTasks: () => void
  loading: boolean
  setLoading: (val: boolean) => void

  printModalOpen: boolean
  setPrintModalOpen: (val: boolean) => void
  printLang: string
  setPrintLang: (val: string) => void
  printWorker: string
  setPrintWorker: (val: string) => void
  printMode?: "print" | "app"
  isOutputProcessing?: boolean
  executeOutputSequence: () => void

  workerQrModalOpen: boolean
  setWorkerQrModalOpen: (val: boolean) => void
  qrModalOpen: boolean
  setQrModalOpen: (val: boolean) => void
  workersModalOpen: boolean
  setWorkersModalOpen: (val: boolean) => void
  teamsModalOpen: boolean
  setTeamsModalOpen: (val: boolean) => void
  configModalOpen: boolean
  setConfigModalOpen: (val: boolean) => void
  integrationsModalOpen: boolean
  setIntegrationsModalOpen: (val: boolean) => void
  
  promptModalData: any
  setPromptModalData: (val: any) => void
  confirmModalData: any
  setConfirmModalData: (val: any) => void
  
  qrSettings: any
  setQrSettings: (val: any) => void
  saveQrSettings: (val: any) => void
  activeDepts?: string[]
  confirmAction?: (
    title: string,
    onConfirm: () => void,
    options?: { variant?: "danger" | "warning" | "primary"; confirmLabel?: string }
  ) => void
  
  reportsModalOpen: boolean
  setReportsModalOpen: (val: boolean) => void
  reportsStart: string
  setReportsStart: (val: string) => void
  reportsEnd: string
  setReportsEnd: (val: string) => void
  isReportsLoading: boolean
  loadReports: () => void
  reportsData: any[]
  handlePrintReports: () => void
  
  telegramBotToken: string
  setTelegramBotToken: (val: string) => void
  telegramChatId: string
  setTelegramChatId: (val: string) => void
  whatsappInstance: string
  setWhatsappInstance: (val: string) => void
  whatsappToken: string
  setWhatsappToken: (val: string) => void

  exportTasksToCSV?: () => void
  handleCleanupTasks?: (days: number) => void
  maxInspectors?: number
}

export function AdminModals({
  tenantId, tenantName, tasks, teams, setTeams, workers, setWorkers,
  categories, setCategories, systemTeams, setSystemTeams, loadTasks,
  loading, setLoading,
  printModalOpen, setPrintModalOpen, printLang, setPrintLang, printWorker, setPrintWorker, printMode, isOutputProcessing, executeOutputSequence,
  workerQrModalOpen, setWorkerQrModalOpen, qrModalOpen, setQrModalOpen,
  workersModalOpen, setWorkersModalOpen, teamsModalOpen, setTeamsModalOpen,
  configModalOpen, setConfigModalOpen, integrationsModalOpen, setIntegrationsModalOpen,
  promptModalData, setPromptModalData, confirmModalData, setConfirmModalData,
  reportsModalOpen, setReportsModalOpen, reportsStart, setReportsStart,
  reportsEnd, setReportsEnd, isReportsLoading, loadReports, reportsData, handlePrintReports,
  telegramBotToken, setTelegramBotToken, telegramChatId, setTelegramChatId,
  whatsappInstance, setWhatsappInstance, whatsappToken, setWhatsappToken,
  qrSettings, setQrSettings, saveQrSettings, activeDepts = [], confirmAction,
  exportTasksToCSV, handleCleanupTasks, maxInspectors
}: AdminModalsProps) {
  const [qrDept, setQrDept] = React.useState("")
  const [qrCustomDept, setQrCustomDept] = React.useState("")
  
  const [localQrMode, setLocalQrMode] = React.useState("24/7")
  const [localQrStart, setLocalQrStart] = React.useState("08:00")
  const [localQrEnd, setLocalQrEnd] = React.useState("17:00")
  const [localAutoAssignQr, setLocalAutoAssignQr] = React.useState(true)
  const [localRequireInspectorPin, setLocalRequireInspectorPin] = React.useState(true)
  const [localInspectorPin, setLocalInspectorPin] = React.useState("2580")

  // Controlled inputs for modal forms
  const [newWorkerName, setNewWorkerName] = React.useState("")
  const [newTeamName, setNewTeamName] = React.useState("")
  const [newAreaName, setNewAreaName] = React.useState("")
  const [newSystemName, setNewSystemName] = React.useState("")
  const [cleanupDays, setCleanupDays] = React.useState<number>(180)

  const wasWorkerQrOpenRef = React.useRef(false)
  const wasQrOpenRef = React.useRef(false)
  const wasWorkersOpenRef = React.useRef(false)
  const wasConfigOpenRef = React.useRef(false)

  const [workerQrGeneratedUrl, setWorkerQrGeneratedUrl] = React.useState("")
  const [qrGeneratedUrl, setQrGeneratedUrl] = React.useState("")
  const [activeConfigArea, setActiveConfigArea] = React.useState<string | null>(null)

  React.useEffect(() => {
    const wasOpen = wasWorkerQrOpenRef.current
    wasWorkerQrOpenRef.current = workerQrModalOpen
    if (workerQrModalOpen && !wasOpen && qrSettings) {
      setLocalQrMode(qrSettings.mode || "24/7")
      setLocalQrStart(qrSettings.start || "08:00")
      setLocalQrEnd(qrSettings.end || "17:00")
    }
  }, [workerQrModalOpen, qrSettings])

  React.useEffect(() => {
    const wasOpen = wasQrOpenRef.current
    wasQrOpenRef.current = qrModalOpen
    if (qrModalOpen && !wasOpen && qrSettings) {
      if (qrSettings.requireInspectorPin !== undefined) {
        setLocalRequireInspectorPin(Boolean(qrSettings.requireInspectorPin))
      }
      if (qrSettings.inspectorPin) {
        setLocalInspectorPin(String(qrSettings.inspectorPin))
      }
    }
  }, [qrModalOpen, qrSettings])

  React.useEffect(() => {
    const wasOpen = wasWorkersOpenRef.current
    wasWorkersOpenRef.current = workersModalOpen
    if (workersModalOpen && !wasOpen) {
      setNewWorkerName("")
      if (qrSettings && qrSettings.autoAssignQrToWorker !== undefined) {
        setLocalAutoAssignQr(Boolean(qrSettings.autoAssignQrToWorker))
      }
    }
  }, [workersModalOpen, qrSettings])

  React.useEffect(() => {
    const wasOpen = wasConfigOpenRef.current
    wasConfigOpenRef.current = configModalOpen
    if (configModalOpen && !wasOpen) {
      setNewAreaName("")
      setNewSystemName("")
      const areaKeys = categories ? Object.keys(categories) : []
      if (areaKeys.length > 0 && (!activeConfigArea || !categories?.[activeConfigArea])) {
        setActiveConfigArea(areaKeys[0])
      }
    }
  }, [configModalOpen, categories, activeConfigArea])

  const hiddenQrDeptsSet = React.useMemo(() => {
    const arr = Array.isArray(qrSettings?.hiddenQrDepartments) ? qrSettings.hiddenQrDepartments : []
    return new Set<string>(arr)
  }, [qrSettings])

  const combinedDeptOptions = React.useMemo(() => {
    return Array.from(
      new Set([
        ...activeDepts,
        ...tasks.map(t => t.dept)
      ].filter(d => d && d !== "QR" && d !== "כללי" && !hiddenQrDeptsSet.has(d)))
    )
  }, [activeDepts, tasks, hiddenQrDeptsSet])

  const handleDeleteDepartment = (deptName: string) => {
    if (!tenantId || !deptName) return
    const runDelete = async () => {
      try {
        const res = await fetch(`/api/${tenantId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "DELETE_DEPARTMENT", departmentName: deptName })
        })
        const out = await res.json()
        if (out.status === "success") {
          setQrDept("")
          if (out.qrSettings) setQrSettings(out.qrSettings)
          toast(`המחלקה "${deptName}" הוסרה מרשימת ה-QR`, "success")
          loadTasks()
        } else {
          toast(out.error || "שגיאה במחיקת מחלקה", "error")
        }
      } catch (e) {
        toast("שגיאת תקשורת", "error")
      }
    }
    if (confirmAction) {
      confirmAction(`האם להסיר את המחלקה "${deptName}" מרשימת ה-Report QR? (המשימות והסינון הראשי לא יושפעו)`, runDelete, {
        variant: "danger",
        confirmLabel: "הסר מהרשימה"
      })
    } else if (window.confirm(`להסיר את המחלקה "${deptName}" מרשימת ה-QR?`)) {
      runDelete()
    }
  }

  const handleClearAllDepartments = () => {
    if (!tenantId) return
    const runClear = async () => {
      try {
        const res = await fetch(`/api/${tenantId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "CLEAR_DEPARTMENTS", departmentNames: combinedDeptOptions })
        })
        const out = await res.json()
        if (out.status === "success") {
          setQrDept("")
          setQrCustomDept("")
          if (out.qrSettings) setQrSettings(out.qrSettings)
          toast("רשימת המחלקות ב-Report QR נוקתה בהצלחה!", "success")
          loadTasks()
        } else {
          toast(out.error || "שגיאה בניקוי הרשימה", "error")
        }
      } catch (e) {
        toast("שגיאת תקשורת", "error")
      }
    }
    if (confirmAction) {
      confirmAction(
        "האם לנקות את רשימת המחלקות ב-Report QR (מחלקות בדיקה ישנות)? המשימות הקיימות והסינון ליד היומן לא יושפעו כלל.",
        runClear,
        { variant: "danger", confirmLabel: "נקה רשימה" }
      )
    } else if (window.confirm("לנקות את רשימת המחלקות ב-Report QR?")) {
      runClear()
    }
  }

  const handleAddWorkerItem = () => {
    const val = newWorkerName.trim()
    if (!val) return
    if (workers.find(wx => wx.name === val)) {
      toast("שם עובד כבר קיים", "error")
      return
    }
    setWorkers([...workers, { id: "", name: val, isQrDuty: false }])
    setNewWorkerName("")
  }

  const handleSaveWorkers = async () => {
    const val = newWorkerName.trim()
    const finalWorkers = [...workers]
    if (val && !finalWorkers.find(wx => wx.name === val)) {
      finalWorkers.push({ id: "", name: val, isQrDuty: false })
    }
    setLoading(true)
    try {
      const res = await fetch(`/api/${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE_WORKERS",
          workers: finalWorkers,
          autoAssignQrToWorker: localAutoAssignQr
        })
      })
      const out = await res.json()
      if (out.status === "success") {
        if (out.qrSettings) setQrSettings(out.qrSettings)
        setNewWorkerName("")
        toast("רשימת העובדים והגדרות ניתוב QR נשמרו", "success")
        setWorkersModalOpen(false)
        loadTasks()
      } else {
        toast(out.message || "שגיאה בשמירה", "error")
      }
    } catch (e) {
      toast("שגיאת תקשורת", "error")
    } finally {
      setLoading(false)
    }
  }

  const handleAddTeamItem = () => {
    const val = newTeamName.trim()
    if (!val) return
    if (teams.find(tx => tx.name === val)) {
      toast("צוות כבר קיים", "error")
      return
    }
    setTeams([...teams, { id: "t_" + Date.now(), name: val }])
    setNewTeamName("")
  }

  const handleSaveTeams = async () => {
    const val = newTeamName.trim()
    const finalTeams = [...teams]
    if (val && !finalTeams.find(tx => tx.name === val)) {
      finalTeams.push({ id: "t_" + Date.now(), name: val })
    }
    setLoading(true)
    try {
      const res = await fetch(`/api/${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SAVE_TEAMS", teams: finalTeams.map(t => t.name) })
      })
      const out = await res.json()
      if (out.status === "success" || !out.error) {
        setNewTeamName("")
        toast("רשימת הצוותים נשמרה", "success")
        setTeamsModalOpen(false)
        loadTasks()
      } else {
        toast(out.message || "שגיאה בשמירה", "error")
      }
    } catch (e) {
      toast("שגיאת תקשורת", "error")
    } finally {
      setLoading(false)
    }
  }

  const handleAddAreaItem = () => {
    const val = newAreaName.trim()
    if (!val) return
    if (!categories || !categories[val]) {
      setCategories({ ...(categories || {}), [val]: [] })
      setNewAreaName("")
      setActiveConfigArea(val)
    } else {
      toast("אזור זה כבר קיים", "info")
    }
  }

  const handleAddSystemItem = () => {
    const val = newSystemName.trim()
    if (!val || !activeConfigArea) return
    if (!(categories?.[activeConfigArea] || []).includes(val)) {
      const newC = { ...(categories || {}) }
      if (!newC[activeConfigArea]) newC[activeConfigArea] = []
      newC[activeConfigArea] = [...newC[activeConfigArea], val]
      setCategories(newC)
      setNewSystemName("")
    } else {
      toast("מערכת זו כבר קיימת באזור הנבחר", "info")
    }
  }

  const handleSaveCategories = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SAVE_CATEGORIES", categories, systemTeams })
      })
      const out = await res.json()
      if (out.status === "success" || !out.error) {
        toast("הגדרות נשמרו בהצלחה", "success")
        setConfigModalOpen(false)
        loadTasks()
      } else {
        toast(out.message || "שגיאה בשמירה", "error")
      }
    } catch (e) {
      toast("שגיאת תקשורת", "error")
    } finally {
      setLoading(false)
    }
  }

  const handleSaveIntegrations = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SAVE_INTEGRATIONS", telegramBotToken, telegramChatId, whatsappInstance, whatsappToken })
      })
      const out = await res.json()
      if (out.status === "success") {
        toast("אינטגרציות נשמרו בהצלחה", "success")
        setIntegrationsModalOpen(false)
        loadTasks()
      } else {
        toast(out.message || "שגיאה בשמירת אינטגרציות", "error")
      }
    } catch (e) {
      toast("שגיאת רשת", "error")
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      {/* 1. Print / WorkerApp Dispatch Modal */}
      <Modal 
        isOpen={printModalOpen} 
        onClose={() => !isOutputProcessing && setPrintModalOpen(false)} 
        title={printMode === "app" ? "שליחה לאפליקציית עובד" : "הגדרות הדפסה"}
        subtitle={printMode === "app" ? "שיוך משימות נבחרות ושליחת התראה ל-WorkerApp" : "בחירת שפת תרגום ושיוך עובד לכרטיסי העבודה"}
        icon={printMode === "app" ? "fa-mobile-alt" : "fa-print"}
        iconVariant={printMode === "app" ? "purple" : "indigo"}
        size="sm"
        footer={
          <>
            <Button 
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-black h-11 rounded-xl flex items-center justify-center gap-2 shadow-sm" 
              onClick={executeOutputSequence}
              disabled={isOutputProcessing}
            >
              {isOutputProcessing ? (
                <>
                  <i className="fas fa-spinner fa-spin"></i>
                  <span>{printMode === "app" ? "שולח לאפליקציה..." : "מעבד ומכין להדפסה..."}</span>
                </>
              ) : (
                <>
                  <i className={printMode === "app" ? "fas fa-paper-plane" : "fas fa-print"}></i>
                  <span>{printMode === "app" ? "שלח לאפליקציה" : "אישור והדפסה"}</span>
                </>
              )}
            </Button>
            <Button variant="outline" className="h-11 px-6 rounded-xl font-bold" disabled={isOutputProcessing} onClick={() => setPrintModalOpen(false)}>ביטול</Button>
          </>
        }
      >
        <div className="space-y-4">
          {printMode === "print" && (
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">שפת הדפסה</label>
              <Select value={printLang} onChange={e => setPrintLang(e.target.value)} disabled={isOutputProcessing} className="w-full h-11">
                <option value="he">עברית</option>
                <option value="ru">Русский</option>
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </Select>
            </div>
          )}
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">{printMode === "app" ? "בחר עובד לקבלת המשימות" : "שיוך לעובד (אופציונלי)"}</label>
            <Select value={printWorker} onChange={e => setPrintWorker(e.target.value)} disabled={isOutputProcessing} className="w-full h-11">
              <option value="">-- {printMode === "app" ? "כל העובדים / ללא שיוך" : "ללא שיוך מיוחד"} --</option>
              {workers.map(w => (
                <option key={w.id} value={w.name}>{w.name}</option>
              ))}
            </Select>
          </div>
        </div>
      </Modal>

      {/* 2. Worker Report QR Modal */}
      <Modal
        isOpen={workerQrModalOpen}
        onClose={() => setWorkerQrModalOpen(false)}
        title="אפליקציית דיווח (Report QR)"
        subtitle="יצירת קוד QR לדיווח תקלות מהשטח והגדרת שעות פעילות"
        icon="fa-qrcode"
        iconVariant="blue"
        size="lg"
        footer={
          <Button variant="outline" className="w-full h-11 rounded-xl font-bold" onClick={() => setWorkerQrModalOpen(false)}>
            סגור
          </Button>
        }
      >
        <div className="space-y-4 text-center">
          <div className="flex flex-col gap-2 text-right" dir="rtl">
            <div className="flex items-center justify-between gap-2">
              <label className="font-bold text-sm text-gray-700">בחר מחלקה לדיווח (אופציונלי):</label>
              {combinedDeptOptions.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllDepartments}
                  className="text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1"
                  title="ניקוי כל המחלקות הישנות מהרשימה (ללא מחיקת משימות)"
                >
                  <i className="fas fa-broom"></i>
                  <span>נקה רשימה ({combinedDeptOptions.length})</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Select 
                className="flex-1 min-w-0 h-11 bg-gray-50 font-bold"
                value={qrDept}
                onChange={(e) => setQrDept(e.target.value)}
                title={qrDept && qrDept !== 'custom' ? qrDept : "כללי (ללא מחלקה)"}
              >
                <option value="">-- כללי (ללא מחלקה) --</option>
                {combinedDeptOptions.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
                <option value="custom">-- אחר (הזן ידנית) --</option>
              </Select>
              {qrDept && qrDept !== 'custom' && (
                <button
                  type="button"
                  onClick={() => handleDeleteDepartment(qrDept)}
                  className="h-11 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-bold text-xs shrink-0 transition-colors flex items-center gap-1"
                  title={`מחק את המחלקה "${qrDept}" מהרשימה`}
                >
                  <i className="fas fa-trash-alt"></i>
                </button>
              )}
            </div>
            {qrDept === 'custom' && (
              <Input 
                placeholder="הכנס שם מחלקה..." 
                value={qrCustomDept} 
                onChange={(e) => setQrCustomDept(e.target.value)} 
                className="mt-1 text-right h-11"
              />
            )}
          </div>

          <Button className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold h-11 rounded-xl" onClick={() => {
            const deptToUse = (qrDept === 'custom' ? qrCustomDept : qrDept).trim();
            if (deptToUse && hiddenQrDeptsSet.has(deptToUse)) {
              const nextHidden = (qrSettings?.hiddenQrDepartments || []).filter((d: string) => d !== deptToUse);
              saveQrSettings({ ...qrSettings, hiddenQrDepartments: nextHidden });
            }
            const url = window.location.origin + "/report.html?tenantId=" + tenantId + (deptToUse ? "&dept=" + encodeURIComponent(deptToUse) : "");
            setWorkerQrGeneratedUrl(url);
          }}>
            <i className="fas fa-qrcode ml-2"></i> הכן קוד QR לדיווח
          </Button>

          {workerQrGeneratedUrl && (
            <div className="flex flex-col items-center p-4 bg-gray-50 rounded-xl border mt-4">
              <p className="text-gray-700 font-bold mb-2">סרוק את הקוד מטה:</p>
              <img src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(workerQrGeneratedUrl)}`} alt="QR Code" className="w-48 h-48 border bg-white p-2 rounded shadow-sm" />
              <a href={workerQrGeneratedUrl} target="_blank" className="mt-3 text-sm font-medium text-blue-600 hover:underline break-all text-center px-4">{workerQrGeneratedUrl}</a>
              <div className="mt-4 flex gap-2 w-full">
                <Button variant="outline" className="flex-1 font-bold border-blue-600 text-blue-600" onClick={() => window.open(workerQrGeneratedUrl, "_blank")}>פתח קישור</Button>
                <Button variant="outline" className="flex-1 font-bold border-orange-500 text-orange-600" onClick={() => {
                  const deptToUse = qrDept === 'custom' ? qrCustomDept : qrDept;
                  printHtmlInIframe(`
                    <!DOCTYPE html>
                    <html dir="rtl">
                    <head>
                      <meta charset="utf-8">
                      <title>Report QR - ${tenantName}</title>
                      <style>
                        @page {
                          size: A4 portrait;
                          margin: 15mm;
                        }
                        * { box-sizing: border-box; }
                        body {
                          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                          text-align: center;
                          background: #f8fafc;
                          color: #0f172a;
                          margin: 0;
                          padding: 30px 15px;
                          display: flex;
                          flex-direction: column;
                          align-items: center;
                          justify-content: center;
                          min-height: 100vh;
                        }
                        .print-card {
                          background: white;
                          border: 4px solid #4f46e5;
                          border-radius: 28px;
                          display: inline-block;
                          padding: 36px 44px;
                          max-width: 520px;
                          width: 100%;
                          box-shadow: 0 15px 35px rgba(0, 0, 0, 0.08);
                          position: relative;
                        }
                        .org-title {
                          font-size: 28px;
                          font-weight: 900;
                          color: #3730a3;
                          margin: 0 0 6px 0;
                          line-height: 1.2;
                        }
                        .card-title {
                          font-size: 19px;
                          font-weight: 700;
                          color: #475569;
                          margin: 0 0 16px 0;
                        }
                        .dept-badge {
                          display: inline-block;
                          background: #eef2ff;
                          color: #4338ca;
                          border: 2px dashed #818cf8;
                          padding: 8px 24px;
                          border-radius: 9999px;
                          font-size: 22px;
                          font-weight: 800;
                          margin-bottom: 22px;
                        }
                        .qr-frame {
                          background: #ffffff;
                          border: 3px solid #e2e8f0;
                          border-radius: 22px;
                          padding: 16px;
                          display: inline-block;
                          margin-bottom: 22px;
                          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.03);
                        }
                        .qr-frame img {
                          display: block;
                          width: 260px;
                          height: 260px;
                          border-radius: 12px;
                        }
                        .instructions-box {
                          background: #f8fafc;
                          border: 2px solid #e2e8f0;
                          border-radius: 18px;
                          padding: 14px 18px;
                          display: flex;
                          flex-direction: column;
                          gap: 8px;
                          text-align: center;
                        }
                        .lang-row {
                          display: flex;
                          align-items: center;
                          justify-content: center;
                          gap: 8px;
                          font-weight: 800;
                        }
                        .lang-he { font-size: 18px; color: #1e1b4b; }
                        .lang-ru { font-size: 15px; color: #334155; font-family: 'Segoe UI', Arial, sans-serif; }
                        .lang-ar { font-size: 17px; color: #065f46; font-family: 'Segoe UI', Tahoma, sans-serif; }
                        .lang-icon { font-size: 16px; }
                        .footer-note {
                          margin-top: 16px;
                          font-size: 12px;
                          color: #94a3b8;
                          font-weight: 600;
                        }
                        .no-print {
                          margin-top: 24px;
                        }
                        .print-btn {
                          padding: 12px 36px;
                          font-size: 16px;
                          font-weight: 800;
                          cursor: pointer;
                          background: #4f46e5;
                          color: white;
                          border: none;
                          border-radius: 12px;
                          box-shadow: 0 4px 15px rgba(79, 70, 229, 0.35);
                          transition: all 0.2s;
                        }
                        .print-btn:hover {
                          background: #4338ca;
                          transform: translateY(-1px);
                        }
                        @media print {
                          body {
                            background: white;
                            padding: 0;
                            min-height: auto;
                          }
                          .print-card {
                            box-shadow: none;
                            border: 4px solid #4338ca;
                            page-break-inside: avoid;
                            margin: 0 auto;
                          }
                          .no-print {
                            display: none !important;
                          }
                        }
                      </style>
                    </head>
                    <body>
                      <div class="print-card">
                        <div class="org-title">${tenantName}</div>
                        <div class="card-title">דיווח תקלות וליקויים</div>
                        
                        <div class="dept-badge">מחלקה: ${deptToUse || 'כללי'}</div><br>
                        
                        <div class="qr-frame">
                          <img src="https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=${encodeURIComponent(workerQrGeneratedUrl)}" alt="QR Code" />
                        </div>

                        <div class="instructions-box">
                          <div class="lang-row lang-he">
                            <span class="lang-icon">📲</span>
                            <span>סרוק כדי לדווח על תקלה</span>
                          </div>
                          <div class="lang-row lang-ru">
                            <span class="lang-icon">📲</span>
                            <span>Отсканируйте, чтобы сообщить о неполадке</span>
                          </div>
                          <div class="lang-row lang-ar">
                            <span class="lang-icon">📲</span>
                            <span>امسح الرمز للإبلاغ عن عطل</span>
                          </div>
                        </div>

                        <div class="footer-note">HCL Maintenance &amp; Facilities Management</div>
                      </div>

                      <div class="no-print">
                        <button class="print-btn" onclick="window.print(); window.close();">🖨️ הדפס כעת (Print)</button>
                      </div>
                    </body>
                    </html>
                  `);
                }}>הדפס</Button>
              </div>
            </div>
          )}

          <div className="mt-8 border-t pt-6 text-right" dir="rtl">
            <h4 className="text-lg font-bold text-gray-800 mb-4">הגדרות שעות פעילות (לכל הדיווחים)</h4>
            
            <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2 border p-3 rounded-xl hover:bg-gray-50 transition-colors">
                    <input type="radio" id="qrMode247" name="qrMode" value="24/7" checked={localQrMode === '24/7'} onChange={() => setLocalQrMode('24/7')} className="w-5 h-5 text-indigo-600 cursor-pointer" />
                    <label htmlFor="qrMode247" className="font-bold text-gray-700 cursor-pointer flex-1">פתוח תמיד (24/7)</label>
                </div>
                
                <div className="flex flex-col gap-2 border p-3 rounded-xl bg-gray-50">
                    <div className="flex items-center gap-2 mb-2">
                        <input type="radio" id="qrModeSchedule" name="qrMode" value="SCHEDULED" checked={localQrMode === 'SCHEDULED'} onChange={() => setLocalQrMode('SCHEDULED')} className="w-5 h-5 text-indigo-600 cursor-pointer" />
                        <label htmlFor="qrModeSchedule" className="font-bold text-gray-700 cursor-pointer flex-1">לפי שעות פעילות</label>
                    </div>
                    
                    {localQrMode === 'SCHEDULED' && (
                      <div className="flex items-center gap-4 pr-7">
                          <div className="flex flex-col flex-1">
                              <label className="text-xs font-bold text-gray-500 mb-1">שעת התחלה</label>
                              <input type="time" value={localQrStart} onChange={e => setLocalQrStart(e.target.value)} className="px-3 py-2 border rounded-lg outline-none w-full font-bold bg-white" dir="ltr" />
                          </div>
                          <div className="flex flex-col flex-1">
                              <label className="text-xs font-bold text-gray-500 mb-1">שעת סיום</label>
                              <input type="time" value={localQrEnd} onChange={e => setLocalQrEnd(e.target.value)} className="px-3 py-2 border rounded-lg outline-none w-full font-bold bg-white" dir="ltr" />
                          </div>
                      </div>
                    )}
                </div>
            </div>

            <Button className="w-full mt-4 bg-gray-800 hover:bg-gray-900 text-white font-bold h-10" onClick={() => saveQrSettings({ ...qrSettings, mode: localQrMode, start: localQrStart, end: localQrEnd })}>
              <i className="fas fa-save ml-2"></i> שמור הגדרות פעילות
            </Button>
          </div>

        </div>
      </Modal>

      {/* 3. Inspector QR Modal */}
      <Modal
        isOpen={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        title="אפליקציית מפקח (QR) ואבטחה"
        subtitle="יצירת קוד QR מאובטח למפקחים, הגדרת PIN וניהול מכשירים"
        icon="fa-user-shield"
        iconVariant="purple"
        size="md"
        footer={
          <Button variant="outline" className="w-full h-11 rounded-xl font-bold" onClick={() => setQrModalOpen(false)}>
            סגור
          </Button>
        }
      >
        <div className="space-y-4 text-center" dir="rtl">

          {/* Inspector Security & PIN Settings */}
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 text-right space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <i className="fas fa-shield-alt text-indigo-600 text-lg"></i>
                <span className="font-black text-indigo-950 text-sm">אבטחת כניסה לאפליקציית מפקח (PWA)</span>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-bold text-indigo-800">
                <input
                  type="checkbox"
                  checked={localRequireInspectorPin}
                  onChange={e => setLocalRequireInspectorPin(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 cursor-pointer"
                />
                דרוש קוד PIN
              </label>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-gray-700 whitespace-nowrap">קוד גישה (PIN):</label>
              <Input
                value={localInspectorPin}
                onChange={e => setLocalInspectorPin(e.target.value.replace(/\s+/g, '').slice(0, 8))}
                placeholder="4 ספרות (למשל 2580)"
                className="flex-1 text-center font-black tracking-widest text-base bg-white border-indigo-300"
                dir="ltr"
              />
              <Button
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3 h-9 shrink-0"
                onClick={() => {
                  if (!localInspectorPin.trim()) return toast("נא להזין קוד גישה למפקח", "error");
                  saveQrSettings({
                    ...qrSettings,
                    inspectorPin: localInspectorPin.trim(),
                    requireInspectorPin: localRequireInspectorPin
                  });
                  if (qrGeneratedUrl) {
                    const pinParam = localRequireInspectorPin ? `&pin=${encodeURIComponent(localInspectorPin.trim())}` : "";
                    setQrGeneratedUrl(`${window.location.origin}/inspector.html?tenantId=${tenantId}${pinParam}`);
                  }
                }}
              >
                <i className="fas fa-save ml-1"></i> שמור קוד
              </Button>
            </div>

            {/* Devices & Reset Section */}
            <div className="pt-3 border-t border-indigo-200/70 space-y-2.5">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-gray-700">
                  <span>📱 מכשירי מפקחים מחוברים:</span>
                  <span className="bg-indigo-100 text-indigo-800 px-2.5 py-0.5 rounded-full font-black text-xs">
                    {(qrSettings?.inspectorDevices || []).length} / {maxInspectors || 1}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const count = (qrSettings?.inspectorDevices || []).length;
                    if (count === 0) {
                      toast("אין כרגע מכשירים מחוברים לאיפוס", "info");
                      return;
                    }
                    const runReset = async () => {
                      try {
                        const res = await fetch(`/api/${tenantId}`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "RESET_INSPECTOR_DEVICES" })
                        });
                        const out = await res.json();
                        if (out.status === "success") {
                          setQrSettings({ ...qrSettings, inspectorDevices: [] });
                          toast("כל מכשירי המפקחים נותקו ואופסו בהצלחה", "success");
                        } else {
                          toast(out.error || "שגיאה באיפוס מכשירים", "error");
                        }
                      } catch (e) {
                        toast("שגיאה באיפוס מכשירים", "error");
                      }
                    };
                    if (confirmAction) {
                      confirmAction(
                        `האם לנתק את כל ${count} המכשירים המחוברים? המפקחים יצטרכו לסרוק את ה-QR מחדש.`,
                        runReset,
                        { variant: "danger", confirmLabel: "נתק מכשירים" }
                      );
                    } else if (window.confirm(`האם לנתק את כל ${count} המכשירים המחוברים?`)) {
                      runReset();
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-sm ${
                    (qrSettings?.inspectorDevices || []).length > 0
                      ? "bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100 cursor-pointer"
                      : "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed opacity-70"
                  }`}
                  title="ניתוק כל מכשירי המפקחים המחוברים"
                >
                  <i className="fas fa-trash-alt"></i>
                  <span>אפס / נתק מכשירים</span>
                </button>
              </div>

              {(qrSettings?.inspectorDevices || []).length > 0 ? (
                <div className="bg-white/90 border border-indigo-100 rounded-lg p-2.5 space-y-1.5 text-xs">
                  <div className="text-[11px] font-bold text-gray-500 mb-1">רשימת מכשירים פעילים:</div>
                  {(qrSettings.inspectorDevices as any[]).map((d: any, idx: number) => (
                    <div key={idx} className="flex justify-between items-center bg-gray-50 px-2.5 py-1 rounded border border-gray-100 text-[11px]">
                      <span className="font-bold text-gray-800">👤 {d.inspectorName || "מפקח"}</span>
                      <span className="text-gray-400 font-mono">
                        {d.lastSeen ? new Date(d.lastSeen).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'פעיל'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-gray-500 italic text-right">
                  * כרגע אין מכשירים מחוברים. ברגע שמפקח יתחבר, הטלפון שלו יירשם כאן אוטומטית.
                </p>
              )}
            </div>
          </div>
          
          <Button className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold h-12" onClick={() => {
            const activePin = localInspectorPin.trim() || "2580";
            saveQrSettings({
              ...qrSettings,
              inspectorPin: activePin,
              requireInspectorPin: localRequireInspectorPin
            });
            const pinParam = localRequireInspectorPin && activePin
              ? `&pin=${encodeURIComponent(activePin)}`
              : "";
            setQrGeneratedUrl(`${window.location.origin}/inspector.html?tenantId=${tenantId}${pinParam}`);
          }}>
            <i className="fas fa-qrcode ml-2"></i> הכן קוד QR מאובטח למפקח
          </Button>

          {qrGeneratedUrl && (
            <div className="flex flex-col items-center p-4 bg-gray-50 rounded-xl border mt-4">
              <p className="text-gray-700 font-bold mb-2">סרוק את הקוד מטה (כולל הרשאת גישה אוטומטית):</p>
              <img src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(qrGeneratedUrl)}`} alt="QR Code" className="w-48 h-48 border bg-white p-2 rounded shadow-sm" />
              {localRequireInspectorPin && (
                <div className="mt-2 bg-indigo-100 text-indigo-900 px-3 py-1 rounded-full text-xs font-black">
                  🔐 קוד גישה (PIN) למפקח: <span dir="ltr" className="tracking-widest">{localInspectorPin}</span>
                </div>
              )}
              <a href={qrGeneratedUrl} target="_blank" className="mt-2 text-xs font-medium text-blue-600 hover:underline break-all text-center px-4">{qrGeneratedUrl}</a>
              <div className="mt-4 flex gap-2 w-full">
                <Button variant="outline" className="flex-1 font-bold border-blue-600 text-blue-600" onClick={() => window.open(qrGeneratedUrl, "_blank")}>פתח קישור</Button>
                <Button variant="outline" className="flex-1 font-bold border-orange-500 text-orange-600" onClick={() => {
                  printHtmlInIframe(`
                    <!DOCTYPE html>
                    <html dir="rtl">
                    <head>
                      <meta charset="utf-8">
                      <title>Inspector QR - ${tenantName}</title>
                      <style>
                        @page { size: A4 portrait; margin: 15mm; }
                        * { box-sizing: border-box; }
                        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; text-align: center; background: #f8fafc; color: #0f172a; margin: 0; padding: 30px 15px; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; }
                        .print-card { background: white; border: 4px solid #059669; border-radius: 28px; display: inline-block; padding: 36px 44px; max-width: 520px; width: 100%; box-shadow: 0 15px 35px rgba(0, 0, 0, 0.08); position: relative; }
                        .org-title { font-size: 28px; font-weight: 900; color: #065f46; margin: 0 0 6px 0; line-height: 1.2; }
                        .card-title { font-size: 20px; font-weight: 700; color: #475569; margin: 0 0 20px 0; }
                        .badge { display: inline-block; background: #ecfdf5; color: #059669; border: 2px dashed #6ee7b7; padding: 8px 24px; border-radius: 9999px; font-size: 22px; font-weight: 800; margin-bottom: 22px; }
                        .qr-frame { background: #ffffff; border: 3px solid #e2e8f0; border-radius: 22px; padding: 16px; display: inline-block; margin-bottom: 18px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.03); }
                        .qr-frame img { display: block; width: 260px; height: 260px; border-radius: 12px; }
                        .pin-box { background: #eef2ff; border: 2px solid #c7d2fe; color: #312e81; font-weight: 900; font-size: 18px; padding: 8px 18px; border-radius: 12px; margin-bottom: 16px; display: inline-block; }
                        .instructions-box { background: #f8fafc; border: 2px solid #e2e8f0; border-radius: 18px; padding: 14px 18px; display: flex; flex-direction: column; gap: 8px; text-align: center; }
                        .lang-row { display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 800; font-size: 17px; color: #065f46; }
                        .footer-note { margin-top: 16px; font-size: 12px; color: #94a3b8; font-weight: 600; }
                        .no-print { margin-top: 24px; }
                        .print-btn { padding: 12px 36px; font-size: 16px; font-weight: 800; cursor: pointer; background: #059669; color: white; border: none; border-radius: 12px; box-shadow: 0 4px 15px rgba(5, 150, 105, 0.35); transition: all 0.2s; }
                        .print-btn:hover { background: #047857; transform: translateY(-1px); }
                        @media print {
                          body { background: white; padding: 0; min-height: auto; }
                          .print-card { box-shadow: none; border: 4px solid #059669; page-break-inside: avoid; margin: 0 auto; }
                          .no-print { display: none !important; }
                        }
                      </style>
                    </head>
                    <body>
                      <div class="print-card">
                        <div class="org-title">${tenantName}</div>
                        <div class="card-title">אפליקציית מפקח</div>
                        <div class="badge">בדיקת מערכות וחדרים</div><br>
                        <div class="qr-frame">
                          <img src="https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=${encodeURIComponent(qrGeneratedUrl)}" alt="Inspector QR Code" />
                        </div><br>
                        ${localRequireInspectorPin ? `<div class="pin-box">🔐 קוד גישה למפקח (PIN): <span dir="ltr">${localInspectorPin}</span></div>` : ''}
                        <div class="instructions-box">
                          <div class="lang-row">
                            <span>📲</span>
                            <span>סרוק כדי להתחבר לממשק הבדיקה של הארגון</span>
                          </div>
                        </div>
                        <div class="footer-note">HCL Maintenance &amp; Facilities Management</div>
                      </div>
                      <div class="no-print">
                        <button class="print-btn" onclick="window.print(); window.close();">🖨️ הדפס כעת (Print)</button>
                      </div>
                    </body>
                    </html>
                  `);
                }}>הדפס</Button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* 4. Workers Management Modal */}
      <Modal
        isOpen={workersModalOpen}
        onClose={() => { setWorkersModalOpen(false); loadTasks(); }}
        title="ניהול עובדים וניתוב QR"
        subtitle="הוספת עובדים, שיוך לצוותים והגדרת אחראי QR בכל צוות"
        icon="fa-user-friends"
        iconVariant="amber"
        size="lg"
        footer={
          <>
            <Button
              disabled={loading}
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-black h-11 rounded-xl shadow-sm"
              onClick={handleSaveWorkers}
            >
              {loading ? <><i className="fas fa-spinner fa-spin ml-2"></i>שומר...</> : <><i className="fas fa-save ml-2"></i>שמור שינויים</>}
            </Button>
            <Button
              variant="outline"
              disabled={loading}
              className="h-11 px-6 rounded-xl font-bold"
              onClick={() => { setWorkersModalOpen(false); loadTasks(); }}
            >
              ביטול
            </Button>
          </>
        }
      >
        <div className="space-y-4" dir="rtl">
          {/* Auto-assign QR Reports Toggle Banner */}
          <div className="bg-purple-50 border border-purple-200 rounded-2xl p-3.5 text-right shadow-xs">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={localAutoAssignQr}
                onChange={e => setLocalAutoAssignQr(e.target.checked)}
                className="w-5 h-5 mt-0.5 rounded text-purple-600 focus:ring-purple-500 cursor-pointer shrink-0"
              />
              <div className="flex-1">
                <div className="font-black text-purple-950 text-sm flex items-center gap-1.5">
                  <i className="fas fa-bolt text-amber-500"></i>
                  ניתוב אוטומטי של קריאות QR לעובד אחראי בצוות (WorkerApp)
                </div>
                <p className="text-xs text-purple-800/80 font-medium mt-1 leading-relaxed">
                  סמן עובד בכל צוות כ-<strong>&quot;⚡ אחראי QR&quot;</strong>. כאשר מתקבלת קריאת QR מהשטח, היא תישלח אוטומטית לאפליקציית ה-WorkerApp שלו (ותמשיך להופיע בראש הפאנל עם תגית QR).
                </p>
              </div>
            </label>
          </div>

          {workers.length === 0 ? (
            <div className="text-center text-gray-400 p-4">אין עובדים ברשימה</div>
          ) : (
            workers.map((w, idx) => (
              <div
                key={idx}
                className={`flex flex-col p-4 rounded-xl border gap-3 transition-all ${
                  w.isQrDuty
                    ? "bg-purple-50/50 border-purple-400 ring-1 ring-purple-300 shadow-xs"
                    : "bg-gray-50 border-gray-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1">
                    <label className="text-sm font-bold text-gray-600 w-14">שם:</label>
                    <Input 
                      className="flex-1 border-gray-300 rounded shadow-sm px-2 py-1 font-bold text-gray-700 bg-white" 
                      value={w.name} 
                      onChange={e => {
                        const newW = [...workers];
                        newW[idx] = { ...newW[idx], name: e.target.value };
                        setWorkers(newW);
                      }} 
                    />
                  </div>
                  {w.isQrDuty && (
                    <span className="inline-flex items-center gap-1 bg-purple-600 text-white text-xs font-black px-2.5 py-1 rounded-full shadow-xs shrink-0">
                      <i className="fas fa-bolt text-amber-300"></i> אחראי QR בצוות
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-sm font-bold text-gray-600 w-14">צוות:</label>
                  <Select 
                    className="flex-1 border-gray-300 rounded shadow-sm text-sm font-bold bg-white" 
                    value={w.teamId || ""}
                    onChange={e => {
                      const newTeamId = e.target.value;
                      const newW = [...workers];
                      if (newW[idx].isQrDuty && newTeamId) {
                        newW.forEach((other, oIdx) => {
                          if (oIdx !== idx && other.teamId === newTeamId) {
                            newW[oIdx] = { ...other, isQrDuty: false };
                          }
                        });
                      }
                      newW[idx] = { ...newW[idx], teamId: newTeamId };
                      setWorkers(newW);
                    }}
                  >
                    <option value="" className="text-gray-400">-- בחר צוות --</option>
                    {teams.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-wrap gap-2 justify-between items-center pt-2 border-t border-gray-200 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const newW = [...workers];
                      const nextDuty = !Boolean(newW[idx].isQrDuty);
                      const targetTeamId = newW[idx].teamId || "";
                      if (nextDuty && targetTeamId) {
                        newW.forEach((other, oIdx) => {
                          if (oIdx !== idx && (other.teamId || "") === targetTeamId) {
                            newW[oIdx] = { ...other, isQrDuty: false };
                          }
                        });
                      }
                      newW[idx] = { ...newW[idx], isQrDuty: nextDuty };
                      setWorkers(newW);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer border ${
                      w.isQrDuty
                        ? "bg-purple-600 text-white border-purple-700 shadow-xs"
                        : "bg-white text-gray-600 border-gray-300 hover:border-purple-400 hover:text-purple-700"
                    }`}
                    title="קבע כעובד שמקבל אוטומטית קריאות QR בצוות זה"
                  >
                    <i className={`fas fa-bolt ${w.isQrDuty ? "text-amber-300" : "text-gray-400"}`}></i>
                    {w.isQrDuty ? "אחראי QR בצוות (פעיל)" : "קבע כאחראי QR בצוות"}
                  </button>

                  <div className="flex gap-2">
                    <Button variant="outline" className="text-blue-600 hover:text-blue-800 p-2 font-bold bg-blue-50 border-blue-200 h-auto text-xs" title="הדפס QR לאפליקציית עובד" onClick={() => {
                      const url = window.location.origin + "/worker.html?tenantId=" + tenantId + "&workerId=" + w.id;
                      printHtmlInIframe(`
                        <html dir="rtl"><head><title>Print Worker QR</title>
                        <style>
                          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; text-align: center; margin-top: 50px; background: white; color: #111827; }
                          .card { border: 4px solid #db2777; border-radius: 20px; display: inline-block; padding: 40px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); }
                          h1 { font-size: 36px; margin-bottom: 10px; color: #db2777; font-weight: 900; }
                          p { font-size: 24px; color: #4b5563; font-weight: bold; margin-bottom: 30px; }
                          .name-badge { display: inline-block; background: #fce7f3; color: #be185d; padding: 10px 20px; border-radius: 12px; font-size: 28px; font-weight: 900; margin-bottom: 30px; border: 2px dashed #f472b6; }
                          .qr-container { padding: 20px; border: 3px solid #e5e7eb; border-radius: 16px; display: inline-block; background: #fff; }
                        </style>
                        </head>
                        <body>
                          <div class="card">
                              <h1>אפליקציית עובד</h1>
                              <p>סרוק כדי להתחבר למשימות שלך</p>
                              <div class="name-badge">עובד: ${w.name}</div><br>
                              <div class="qr-container">
                                <img src="https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(url)}" />
                              </div>
                          </div>
                        </body></html>
                      `);
                    }}><i className="fas fa-qrcode ml-1.5"></i>QR עובד</Button>
                    <Button
                      variant="danger"
                      className="p-2 h-auto"
                      title="מחק עובד"
                      onClick={() => {
                        const runRemove = () => {
                          setWorkers(workers.filter((_, i) => i !== idx));
                        };
                        const msg = `האם אתה בטוח שברצונך למחוק את העובד "${w.name || 'עובד זה'}" מרשימת העובדים? (המחיקה תישמר סופית בלחיצה על "שמור שינויים")`;
                        if (confirmAction) {
                          confirmAction(msg, runRemove, { variant: "danger", confirmLabel: "מחק עובד" });
                        } else if (window.confirm(msg)) {
                          runRemove();
                        }
                      }}
                    ><i className="fas fa-trash-alt"></i></Button>
                  </div>
                </div>
              </div>
            ))
          )}
          
          <div className="flex gap-2 mt-4 pt-4 border-t border-gray-200">
            <Input 
              value={newWorkerName}
              onChange={e => setNewWorkerName(e.target.value)}
              placeholder="שם העובד החדש..." 
              className="flex-grow"
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddWorkerItem();
                }
              }}
            />
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white px-4" onClick={handleAddWorkerItem}><i className="fas fa-plus"></i></Button>
          </div>
        </div>
      </Modal>

      {/* 5. Teams Management Modal */}
      <Modal
        isOpen={teamsModalOpen}
        onClose={() => { setTeamsModalOpen(false); loadTasks(); }}
        title="ניהול צוותים"
        subtitle="הוספת צוותי עבודה וקביעת סדר הצגת הלשוניות בפאנל"
        icon="fa-users-cog"
        iconVariant="emerald"
        size="md"
        footer={
          <>
            <Button
              disabled={loading}
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-black h-11 rounded-xl shadow-sm"
              onClick={handleSaveTeams}
            >
              {loading ? <><i className="fas fa-spinner fa-spin ml-2"></i>שומר...</> : <><i className="fas fa-save ml-2"></i>שמור שינויים</>}
            </Button>
            <Button
              variant="outline"
              disabled={loading}
              className="h-11 px-6 rounded-xl font-bold"
              onClick={() => { setTeamsModalOpen(false); loadTasks(); }}
            >
              ביטול
            </Button>
          </>
        }
      >
        <div className="space-y-4" dir="rtl">
          <p className="text-xs text-gray-500">באפשרותך לשנות את סדר הצוותים (והלשוניות) באמצעות החצים למעלה/למטה:</p>
          {teams.length === 0 ? (
            <div className="text-center text-gray-400 p-4">אין צוותים מוגדרים</div>
          ) : (
            teams.map((t, idx) => (
              <div key={idx} className="flex justify-between items-center bg-gray-50 p-3 rounded-xl border border-gray-200 gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      className={`w-7 h-7 flex items-center justify-center rounded bg-white border border-gray-200 shadow-xs transition-colors ${idx === 0 ? "opacity-30 cursor-not-allowed text-gray-300" : "hover:bg-blue-50 text-blue-600 hover:border-blue-300"}`}
                      onClick={() => {
                        if (idx > 0) {
                          const newT = [...teams];
                          const [item] = newT.splice(idx, 1);
                          newT.splice(idx - 1, 0, item);
                          setTeams(newT);
                        }
                      }}
                      title="הזז למעלה"
                    >
                      <i className="fas fa-chevron-up text-xs"></i>
                    </button>
                    <button
                      type="button"
                      disabled={idx === teams.length - 1}
                      className={`w-7 h-7 flex items-center justify-center rounded bg-white border border-gray-200 shadow-xs transition-colors ${idx === teams.length - 1 ? "opacity-30 cursor-not-allowed text-gray-300" : "hover:bg-blue-50 text-blue-600 hover:border-blue-300"}`}
                      onClick={() => {
                        if (idx < teams.length - 1) {
                          const newT = [...teams];
                          const [item] = newT.splice(idx, 1);
                          newT.splice(idx + 1, 0, item);
                          setTeams(newT);
                        }
                      }}
                      title="הזז למטה"
                    >
                      <i className="fas fa-chevron-down text-xs"></i>
                    </button>
                  </div>
                  <span className="font-bold text-gray-800 text-sm mr-2">{t.name}</span>
                </div>
                {t.name !== 'QR' && t.name !== 'כללי' && (
                  <Button variant="danger" className="p-2 h-auto" onClick={() => {
                    const runRemoveTeam = () => {
                      setTeams(teams.filter((_, i) => i !== idx));
                    };
                    const msg = `האם אתה בטוח שברצונך למחוק את הצוות "${t.name}"? (משימות משויכות יעברו לללא צוות בעת השמירה)`;
                    if (confirmAction) {
                      confirmAction(msg, runRemoveTeam, { variant: "danger", confirmLabel: "מחק צוות" });
                    } else if (window.confirm(msg)) {
                      runRemoveTeam();
                    }
                  }} title="מחק צוות"><i className="fas fa-trash-alt"></i></Button>
                )}
              </div>
            ))
          )}
          
          <div className="flex gap-2 mt-4 pt-4 border-t border-gray-200">
            <Input 
              value={newTeamName}
              onChange={e => setNewTeamName(e.target.value)}
              placeholder="שם צוות חדש..." 
              className="flex-grow"
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddTeamItem();
                }
              }}
            />
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white px-4" onClick={handleAddTeamItem}><i className="fas fa-plus"></i></Button>
          </div>
        </div>
      </Modal>

      {/* 6. Config Modal (Categories & Systems) */}
      <Modal
        isOpen={configModalOpen}
        onClose={() => { setConfigModalOpen(false); loadTasks(); }}
        title="ניהול אזורים ומערכות נבדקות"
        subtitle="הגדרת תבנית הבדיקה למפקחים וניתוב אוטומטי לצוותים"
        icon="fa-sliders-h"
        iconVariant="indigo"
        size="xl"
        footer={
          <>
            <Button
              disabled={loading}
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-black h-11 rounded-xl shadow-sm"
              onClick={handleSaveCategories}
            >
              {loading ? <><i className="fas fa-spinner fa-spin ml-2"></i>שומר...</> : <><i className="fas fa-save ml-2"></i>שמור שינויים</>}
            </Button>
            <Button
              variant="outline"
              disabled={loading}
              className="h-11 px-6 rounded-xl font-bold"
              onClick={() => { setConfigModalOpen(false); loadTasks(); }}
            >
              ביטול
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-h-[420px]">
          {/* Areas List (Right in RTL) */}
          <div className="flex flex-col gap-2 bg-gray-50/70 p-3.5 rounded-2xl border border-gray-200">
            <h3 className="font-black text-gray-800 mb-2 border-b pb-2 text-center text-sm">אזורי בדיקה (כמו אמבטיה, חדר)</h3>
            
            <div className="flex gap-2 mb-3">
              <Input 
                value={newAreaName}
                onChange={e => setNewAreaName(e.target.value)}
                placeholder="הוסף אזור..." 
                className="flex-grow text-sm"
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddAreaItem();
                  }
                }}
              />
              <Button className="bg-indigo-600 hover:bg-indigo-700 px-3" onClick={handleAddAreaItem}><i className="fas fa-plus"></i></Button>
            </div>

            <div className="space-y-2 max-h-[380px] overflow-y-auto custom-scrollbar pr-1">
              {categories && Object.keys(categories).map(area => (
                <div 
                  key={area} 
                  className={`flex justify-between items-center p-3 rounded-xl cursor-pointer border transition-colors ${activeConfigArea === area ? 'bg-indigo-100 border-indigo-300 shadow-inner' : 'bg-white border-gray-200 hover:bg-gray-50 shadow-2xs'}`}
                  onClick={() => setActiveConfigArea(area)}
                >
                  {area !== 'כללי' ? (
                    <button
                      type="button"
                      className="text-red-500 hover:text-red-700 p-1"
                      title="מחק אזור"
                      onClick={(e) => {
                        e.stopPropagation();
                        const runRemoveArea = () => {
                          const newC = {...categories};
                          delete newC[area];
                          setCategories(newC);
                          if (activeConfigArea === area) {
                            const remKeys = Object.keys(newC);
                            setActiveConfigArea(remKeys.length > 0 ? remKeys[0] : null);
                          }
                        };
                        const msg = `האם למחוק את האזור "${area}" ואת כל המערכות שבתוכו?`;
                        if (confirmAction) {
                          confirmAction(msg, runRemoveArea, { variant: "danger", confirmLabel: "מחק אזור" });
                        } else if (window.confirm(msg)) {
                          runRemoveArea();
                        }
                      }}
                    >
                      <i className="fas fa-trash-alt"></i>
                    </button>
                  ) : <div className="w-6"></div>}
                  <span className="font-bold text-gray-800 ml-auto mr-3 text-sm">{area}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Systems List (Left in RTL) */}
          <div className="flex flex-col gap-2 bg-white p-3.5 rounded-2xl border border-gray-200">
            <h3 className="font-black text-gray-800 mb-2 border-b pb-2 text-center bg-gray-100 rounded-xl py-1.5 text-sm">מערכות ב: {activeConfigArea || '...'}</h3>
            {!activeConfigArea ? (
              <div className="text-gray-400 text-center py-8 text-sm">בחר אזור מימין</div>
            ) : (
              <>
                <div className="flex gap-2 mb-3">
                  <Input 
                    value={newSystemName}
                    onChange={e => setNewSystemName(e.target.value)}
                    placeholder="הוסף מערכת (כמו דוש, שקע)..." 
                    className="flex-grow text-sm"
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddSystemItem();
                      }
                    }}
                  />
                  <Button className="bg-indigo-600 hover:bg-indigo-700 px-3" onClick={handleAddSystemItem}><i className="fas fa-plus"></i></Button>
                </div>

                <div className="space-y-2.5 max-h-[380px] overflow-y-auto custom-scrollbar pr-1">
                  {(categories[activeConfigArea] || []).length === 0 ? (
                    <div className="text-center text-gray-400 p-4 text-sm">אין מערכות מוגדרות</div>
                  ) : (
                    (categories[activeConfigArea] || []).map((sys: string, idx: number) => (
                      <div key={idx} className="flex flex-col bg-gray-50/70 p-3 rounded-xl border border-gray-200 shadow-2xs gap-2">
                        <div className="flex justify-between items-start w-full gap-2">
                          <span className="font-bold text-gray-800 text-sm break-words flex-1 text-right">{sys}</span>
                          <button className="text-red-500 hover:text-red-700 p-1 flex-shrink-0" onClick={() => {
                            const newC = {...categories};
                            newC[activeConfigArea] = newC[activeConfigArea].filter((s: string) => s !== sys);
                            setCategories(newC);
                          }}>
                            <i className="fas fa-times"></i>
                          </button>
                        </div>
                        <div className="flex flex-col gap-1 w-full border-t border-gray-200/70 pt-2">
                          <span className="text-xs text-gray-500 font-bold text-right">צוות מטפל:</span>
                          <Select 
                            className="w-full h-9 text-sm rounded-lg border-gray-300 bg-white"
                            value={systemTeams[sys] || ""}
                            onChange={(e) => {
                              setSystemTeams({...systemTeams, [sys]: e.target.value})
                            }}
                            dir="rtl"
                          >
                            <option value="">-- ללא משויך --</option>
                            {teams.map(t => (
                              <option key={t.id} value={t.name}>{t.name}</option>
                            ))}
                          </Select>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </Modal>

      {/* 7. Integrations Modal */}
      <Modal
        isOpen={integrationsModalOpen}
        onClose={() => { setIntegrationsModalOpen(false); loadTasks(); }}
        title="אינטגרציות והתראות (Telegram / WhatsApp)"
        subtitle="חיבור בוט התראות לטלגרם ו-WhatsApp עבור דיווחים וחריגות"
        icon="fa-plug"
        iconVariant="purple"
        size="lg"
        footer={
          <>
            <Button
              onClick={handleSaveIntegrations}
              disabled={loading}
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white h-11 rounded-xl font-black shadow-sm"
            >
              {loading ? <><i className="fas fa-spinner fa-spin ml-2"></i>שומר...</> : <><i className="fas fa-save ml-2"></i>שמור אינטגרציות</>}
            </Button>
            <Button
              variant="outline"
              disabled={loading}
              className="h-11 px-6 rounded-xl font-bold"
              onClick={() => { setIntegrationsModalOpen(false); loadTasks(); }}
            >
              ביטול
            </Button>
          </>
        }
      >
        <div className="space-y-6" dir="rtl">
          {/* Telegram Block */}
          <div className="bg-blue-50/50 border border-blue-100 p-4 rounded-2xl">
            <div className="flex items-center gap-2 mb-4">
              <i className="fab fa-telegram text-2xl text-blue-500"></i>
              <h3 className="font-bold text-gray-800 text-lg">Telegram Bot</h3>
            </div>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">Bot API Token</label>
                <Input value={telegramBotToken} onChange={e => setTelegramBotToken(e.target.value)} placeholder="123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11" className="font-mono text-sm text-left" dir="ltr" />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">Chat ID (קבוצה)</label>
                <Input value={telegramChatId} onChange={e => setTelegramChatId(e.target.value)} placeholder="-1001234567890" className="font-mono text-sm text-left" dir="ltr" />
              </div>
            </div>

            <details className="mt-4 text-sm text-gray-600 bg-white p-3 rounded-xl border border-blue-50 cursor-pointer">
              <summary className="font-bold text-blue-600 flex items-center gap-2"><i className="fas fa-info-circle"></i> הוראות הגדרת Telegram</summary>
              <ol className="list-decimal pl-5 pr-5 mt-2 space-y-1">
                <li>מצאו בטלגרם את הבוט <b>@BotFather</b>.</li>
                <li>שלחו את הפקודה <code>/newbot</code>, בחרו שם ו-username.</li>
                <li>העתיקו את ה-<b>HTTP API Token</b> שקיבלתם לשדה למעלה.</li>
                <li>צרפו את הבוט שיצרתם לקבוצת העבודה שלכם.</li>
                <li>העבירו הודעה מהקבוצה לבוט <b>@RawDataBot</b> כדי לגלות את ה-<b>Chat ID</b> של הקבוצה (מתחיל במינוס).</li>
                <li>הדביקו את ה-<b>Chat ID</b> ושמרו.</li>
              </ol>
            </details>
          </div>

          {/* WhatsApp Block */}
          <div className="bg-green-50/50 border border-green-100 p-4 rounded-2xl">
            <div className="flex items-center gap-2 mb-4">
              <i className="fab fa-whatsapp text-2xl text-green-500"></i>
              <h3 className="font-bold text-gray-800 text-lg">WhatsApp (Green-API)</h3>
            </div>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">Instance ID</label>
                <Input value={whatsappInstance} onChange={e => setWhatsappInstance(e.target.value)} placeholder="7103123456" className="font-mono text-sm text-left" dir="ltr" />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1">API Token</label>
                <Input value={whatsappToken} onChange={e => setWhatsappToken(e.target.value)} placeholder="a1b2c3d4..." className="font-mono text-sm text-left" dir="ltr" />
              </div>
            </div>

            <details className="mt-4 text-sm text-gray-600 bg-white p-3 rounded-xl border border-green-50 cursor-pointer">
              <summary className="font-bold text-green-600 flex items-center gap-2"><i className="fas fa-info-circle"></i> הוראות הגדרת WhatsApp</summary>
              <ol className="list-decimal pl-5 pr-5 mt-2 space-y-1">
                <li>הירשמו לשירות <a href="https://green-api.com" target="_blank" className="text-blue-500 underline">Green-API</a>.</li>
                <li>צרו Instance חדש באזור האישי.</li>
                <li>סרקו את קוד ה-QR כדי לחבר את מספר הווטסאפ שלכם.</li>
                <li>העתיקו את <b>Instance ID</b> ואת <b>API Token Instance</b> והדביקו כאן.</li>
              </ol>
            </details>
          </div>
        </div>
      </Modal>

      {/* 8. Prompt Modal (Multi-line Textarea for Editing Task Notes) */}
      <Modal
        isOpen={promptModalData.isOpen}
        onClose={() => setPromptModalData({...promptModalData, isOpen: false})}
        title="עריכת הערות ופירוט התקלה"
        subtitle="עדכן את ההערה המופיעה בכרטיס המשימה (Ctrl+Enter לשמירה מהירה)"
        icon="fa-pen"
        iconVariant="indigo"
        size="md"
        zIndexClass="z-[70]"
        footer={
          <>
            <Button
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-black h-11 rounded-xl shadow-sm"
              onClick={() => {
                promptModalData.onConfirm(promptModalData.value);
                setPromptModalData({...promptModalData, isOpen: false});
              }}
            >
              <i className="fas fa-save ml-2"></i>שמור שינויים
            </Button>
            <Button
              variant="outline"
              className="h-11 px-6 rounded-xl font-bold"
              onClick={() => setPromptModalData({...promptModalData, isOpen: false})}
            >
              ביטול
            </Button>
          </>
        }
      >
        <div className="space-y-3" dir="rtl">
          <label className="block text-sm font-bold text-gray-700">{promptModalData.title}</label>
          <textarea
            autoFocus
            rows={4}
            value={promptModalData.value}
            onChange={(e) => setPromptModalData({...promptModalData, value: e.target.value})}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                promptModalData.onConfirm(promptModalData.value);
                setPromptModalData({...promptModalData, isOpen: false});
              }
            }}
            placeholder="הזן הערה או הנחיה מפורטת..."
            className="w-full rounded-xl border border-gray-300 bg-white text-slate-800 p-3 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none leading-relaxed"
          />
        </div>
      </Modal>

      {/* 9. Confirm Modal */}
      <Modal
        isOpen={confirmModalData.isOpen}
        onClose={() => setConfirmModalData({...confirmModalData, isOpen: false})}
        title="אישור פעולה"
        icon={confirmModalData.variant === "danger" ? "fa-trash-alt" : "fa-exclamation-triangle"}
        iconVariant={confirmModalData.variant === "danger" ? "rose" : "indigo"}
        size="sm"
        zIndexClass="z-[70]"
        footer={
          <>
            <Button
              className={`flex-1 text-white font-black h-11 rounded-xl shadow-sm ${
                confirmModalData.variant === "danger"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-indigo-600 hover:bg-indigo-700"
              }`}
              onClick={() => {
                confirmModalData.onConfirm();
                setConfirmModalData({...confirmModalData, isOpen: false});
              }}
            >
              {confirmModalData.confirmLabel || "אישור"}
            </Button>
            <Button
              variant="outline"
              className="h-11 px-6 rounded-xl font-bold"
              onClick={() => setConfirmModalData({...confirmModalData, isOpen: false})}
            >
              ביטול
            </Button>
          </>
        }
      >
        <p className="text-base text-center font-bold text-slate-700 py-2 leading-relaxed">{confirmModalData.title}</p>
      </Modal>

      {/* 10. Reports & Archive Modal */}
      <Modal
        isOpen={reportsModalOpen}
        onClose={() => setReportsModalOpen(false)}
        title="דוחות פחת, היסטוריה וארכיון"
        subtitle="סינון נתונים לפי טווח תאריכים, הדפסה וייצוא לאקסל (CSV)"
        icon="fa-chart-bar"
        iconVariant="blue"
        size="2xl"
        footer={
          <>
            <Button className="bg-indigo-600 hover:bg-indigo-700 text-white font-black h-11 px-6 rounded-xl shadow-sm" onClick={handlePrintReports}>
              <i className="fas fa-print ml-2"></i>הדפסת דוח
            </Button>
            <div className="mr-auto text-sm font-bold text-slate-600">
              סה&quot;כ משימות בדוח: <span className="text-indigo-700 font-black">{reportsData.length}</span>
            </div>
            <Button variant="outline" className="h-11 px-6 rounded-xl font-bold" onClick={() => setReportsModalOpen(false)}>
              סגור
            </Button>
          </>
        }
      >
        <div className="flex flex-col space-y-4">
           <div className="flex flex-wrap items-end gap-4">
             <div className="flex-1 min-w-[200px]">
               <label className="block text-sm text-gray-600 mb-1.5 font-bold">מתאריך</label>
               <DatePicker value={reportsStart ? new Date(reportsStart) : undefined} onChange={d => setReportsStart(d ? format(d, "yyyy-MM-dd") : "")} />
             </div>
             <div className="flex-1 min-w-[200px]">
               <label className="block text-sm text-gray-600 mb-1.5 font-bold">עד תאריך</label>
               <DatePicker value={reportsEnd ? new Date(reportsEnd) : undefined} onChange={d => setReportsEnd(d ? format(d, "yyyy-MM-dd") : "")} />
             </div>
             <Button className="bg-indigo-600 text-white hover:bg-indigo-700 shadow px-8 h-12 text-base font-bold rounded-xl" onClick={loadReports}>
               {isReportsLoading ? "טוען..." : "חפש"}
             </Button>
           </div>
           
           <div className="max-h-[42vh] overflow-auto border border-gray-200 rounded-2xl bg-white shadow-inner custom-scrollbar relative">
             <table className="w-full text-sm text-right border-collapse">
               <thead className="bg-gray-100 sticky top-0 z-10 shadow-sm">
                 <tr>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">תאריך</th>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">מחלקה</th>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">חדר</th>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">מערכת / תקלה</th>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">הערות</th>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">סטטוס</th>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">משויך ל</th>
                   <th className="p-3.5 font-bold text-gray-700 border-b border-gray-200">מפקח</th>
                 </tr>
               </thead>
               <tbody className="divide-y divide-gray-100">
                 {reportsData.length === 0 ? (
                   <tr><td colSpan={8} className="p-10 text-center text-gray-500 text-base font-bold bg-gray-50/50">אין נתונים לתאריכים אלו</td></tr>
                 ) : (
                   reportsData.map(t => (
                     <tr key={t.id} className="hover:bg-blue-50/30 transition-colors group">
                       <td className="p-3.5 whitespace-nowrap text-gray-600">{t.dateStr}</td>
                       <td className="p-3.5 font-medium text-gray-800">{t.department}</td>
                       <td className="p-3.5 text-gray-700">{t.room}</td>
                       <td className="p-3.5 font-bold text-indigo-700">{t.defect}</td>
                       <td className="p-3.5 text-gray-600 max-w-xs truncate" title={t.comment}>{t.comment}</td>
                       <td className="p-3.5 whitespace-nowrap">
                         <span className={`px-3 py-1 rounded-full text-xs font-bold ${t.status === 'הושלם' ? 'bg-green-100 text-green-800 border border-green-200' : 'bg-orange-100 text-orange-800 border border-orange-200'}`}>
                           {t.status}
                         </span>
                       </td>
                       <td className="p-3.5 whitespace-nowrap text-gray-700 font-medium">{t.worker}</td>
                       <td className="p-3.5 text-gray-600">{t.inspector}</td>
                     </tr>
                   ))
                 )}
               </tbody>
             </table>
           </div>

            {/* Data Management Section (Export CSV & Cleanup) */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between bg-slate-50 p-3.5 rounded-2xl border border-slate-200 gap-3" dir="rtl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-700 shrink-0">
                  <i className="fas fa-database text-lg"></i>
                </div>
                <div>
                  <h4 className="font-bold text-gray-800 text-sm">ניהול נתונים וארכיון</h4>
                  <p className="text-xs text-gray-500">ייצוא כל הנתונים לקובץ Excel/CSV או מחיקת משימות סגורות ישנות</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 items-center justify-end">
                <Button variant="outline" className="bg-white hover:bg-emerald-50 border-emerald-300 text-emerald-700 font-bold shadow-xs flex items-center gap-2 h-10 px-4" onClick={exportTasksToCSV}>
                  <i className="fas fa-file-excel text-green-600 text-base"></i>
                  <span>ייצא את כל המשימות (CSV)</span>
                </Button>
                <div className="flex items-center gap-2 bg-white border border-gray-300 rounded-lg px-2.5 py-1 h-10 shadow-xs">
                  <label className="text-xs font-bold text-gray-600 whitespace-nowrap">מחק סגורות:</label>
                  <select
                    value={cleanupDays}
                    onChange={e => setCleanupDays(parseInt(e.target.value, 10) || 180)}
                    className="bg-transparent font-bold text-xs text-gray-700 outline-none cursor-pointer pr-1"
                  >
                    <option value={90}>מעל 3 חודשים</option>
                    <option value={180}>מעל חצי שנה</option>
                    <option value={365}>מעל שנה</option>
                  </select>
                  <button 
                    type="button" 
                    className="bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-bold text-xs px-3 py-1 rounded transition-colors"
                    onClick={() => {
                      if (handleCleanupTasks) handleCleanupTasks(cleanupDays);
                    }}
                  >
                    <i className="fas fa-trash-alt ml-1"></i>נקה
                  </button>
                </div>
              </div>
            </div>
        </div>
      </Modal>


    </>
  )
}
