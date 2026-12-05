"use client"

import * as React from "react"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { toast } from "@/components/ui/Toast"

export default function LoginPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)

  // Recovery modal state
  const [recoverOpen, setRecoverOpen] = useState(false)
  const [recoverTab, setRecoverTab] = useState<"tenant" | "superadmin">("tenant")
  const [recoverIdentifier, setRecoverIdentifier] = useState("")
  const [recoverStep, setRecoverStep] = useState<"request" | "verify" | "done" | "no_telegram">("request")
  const [recoverTenantId, setRecoverTenantId] = useState("")
  const [recoverOtp, setRecoverOtp] = useState("")
  const [recoverKey, setRecoverKey] = useState("")
  const [recoverNewPwd, setRecoverNewPwd] = useState("")
  const [recoverNewPwd2, setRecoverNewPwd2] = useState("")
  const [recoverMsg, setRecoverMsg] = useState("")
  const [recoverLoading, setRecoverLoading] = useState(false)
  const [recoveredUsername, setRecoveredUsername] = useState("")

  const router = useRouter()

  const openRecovery = (tab: "tenant" | "superadmin" = "tenant") => {
    setRecoverTab(tab)
    setRecoverStep("request")
    setRecoverOtp("")
    setRecoverKey("")
    setRecoverNewPwd("")
    setRecoverNewPwd2("")
    setRecoverMsg("")
    setRecoveredUsername("")
    setRecoverOpen(true)
  }

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault()
    if (recoverTab === "tenant" && !recoverIdentifier.trim()) {
      toast("נא להזין אימייל, שם משתמש או טלפון", "error")
      return
    }
    setRecoverLoading(true)
    setRecoverMsg("")
    try {
      const res = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REQUEST_RECOVERY",
          mode: recoverTab === "superadmin" ? "superadmin" : "auto",
          identifier: recoverTab === "superadmin" ? "superadmin" : recoverIdentifier.trim()
        })
      })
      const data = await res.json()
      if (!res.ok) {
        toast(data.error || "שגיאה בשליחת הבקשה", "error")
        return
      }
      if (data.status === "otp_sent") {
        if (data.tenantId) setRecoverTenantId(data.tenantId)
        setRecoverStep("verify")
        setRecoverMsg("שם המשתמש וקוד אימות בן 6 ספרות נשלחו אליך לטלגרם! הקוד תקף ל-10 דקות.")
      } else if (data.status === "no_telegram_configured") {
        setRecoverStep("no_telegram")
        setRecoverMsg("טלגרם לשחזור עדיין לא חובר בלוח הסופראדמין.")
      } else {
        setRecoverStep("done")
        setRecoverMsg("פניית שחזור נפתחה ונשלחה למנהל המערכת הראשי.")
      }
    } catch {
      toast("שגיאת רשת", "error")
    } finally {
      setRecoverLoading(false)
    }
  }

  const handleVerifyReset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (recoverNewPwd.trim().length < 4) {
      toast("הסיסמה החדשה חייבת להכיל לפחות 4 תווים", "error")
      return
    }
    if (recoverNewPwd !== recoverNewPwd2) {
      toast("הסיסמאות אינן תואמות", "error")
      return
    }
    setRecoverLoading(true)
    try {
      const res = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "VERIFY_OTP_AND_RESET",
          targetType: recoverTab === "superadmin" ? "superadmin" : "tenant",
          tenantId: recoverTenantId,
          otp: recoverOtp.trim(),
          recoveryKey: recoverKey.trim(),
          newPassword: recoverNewPwd.trim()
        })
      })
      const data = await res.json()
      if (res.ok && data.status === "password_updated") {
        setRecoveredUsername(data.username || "superadmin")
        if (data.username) setEmail(data.username)
        setRecoverStep("done")
        setRecoverMsg(`הסיסמה עודכנה בהצלחה! שם המשתמש שלך: ${data.username || "superadmin"}`)
        toast("הסיסמה עודכנה בהצלחה!", "success")
      } else {
        toast(data.error || "קוד אימות שגוי", "error")
      }
    } catch {
      toast("שגיאת רשת", "error")
    } finally {
      setRecoverLoading(false)
    }
  }

  React.useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('expired=1')) {
      toast("פג תוקף החיבור שלך, נא להתחבר מחדש למערכת", "error");
    }
  }, [])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) {
      toast("נא להזין אימייל וסיסמה", "error")
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      })

      const data = await res.json()

      if (res.ok && data.success) {
        if (data.token) {
          localStorage.setItem("hcl_token", data.token)
        }
        if (data.role) {
          localStorage.setItem("hcl_role", data.role)
        }
        if (data.tenantId && data.tenantId !== 'all') {
          localStorage.setItem("hcl_tenantId", data.tenantId)
        }
        
        toast("התחברת בהצלחה!", "success")
        
        setTimeout(() => {
          if (data.role === 'SUPERADMIN') {
            window.location.href = '/superadmin.html'
          } else {
            router.push('/admin-react')
          }
        }, 700)
      } else {
        toast(data.error || "שגיאה בהתחברות", "error")
      }
    } catch (err) {
      toast("שגיאת רשת, נסה שוב", "error")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#858d9c] flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white p-10 rounded-3xl shadow-2xl border border-gray-100 max-w-md w-full text-center relative overflow-hidden">
        {/* Decorative background shapes */}
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-32 h-32 rounded-full bg-blue-50 opacity-50 pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 -ml-16 -mb-16 w-40 h-40 rounded-full bg-pink-50 opacity-50 pointer-events-none"></div>

        <div className="relative z-10">
          <div className="w-20 h-20 bg-blue-600 text-white rounded-2xl flex items-center justify-center mx-auto mb-6 text-3xl shadow-lg transform rotate-3">
            <i className="fas fa-shield-alt -rotate-3"></i>
          </div>
          
          <h2 className="text-3xl font-black text-gray-800 mb-2">כניסת מנהלים</h2>
          <p className="text-gray-500 mb-8 font-medium">ברוכים השבים! נא להזין פרטי התחברות.</p>
          
          <form onSubmit={handleLogin} className="space-y-5 text-right">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1 ml-1">אימייל או שם משתמש</label>
              <Input 
                type="text" 
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full border-2 border-gray-200 rounded-xl p-4 font-mono text-left focus:border-blue-500 transition-colors bg-gray-50 focus:bg-white" 
                placeholder="admin@example.com" 
                dir="ltr"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1 ml-1">סיסמה</label>
              <div className="relative">
                <Input 
                  type={showPassword ? "text" : "password"} 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full border-2 border-gray-200 rounded-xl p-4 pr-11 font-mono text-left focus:border-blue-500 transition-colors bg-gray-50 focus:bg-white" 
                  placeholder="••••••••" 
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-indigo-600 transition-colors"
                  title={showPassword ? "הסתר סיסמה" : "הצג סיסמה"}
                >
                  <i className={`fas ${showPassword ? "fa-eye-slash" : "fa-eye"}`}></i>
                </button>
              </div>
            </div>

            <Button 
              type="submit" 
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-4 rounded-xl text-lg shadow-md hover:shadow-xl transition-all"
              disabled={loading}
            >
              {loading ? (
                <i className="fas fa-spinner fa-spin text-xl"></i>
              ) : (
                "התחבר למערכת"
              )}
            </Button>

            <div className="flex items-center justify-between pt-2 text-xs font-bold">
              <button
                type="button"
                onClick={() => openRecovery("tenant")}
                className="text-blue-600 hover:text-blue-800 underline transition-colors"
              >
                שכחת שם משתמש או סיסמה?
              </button>
              <button
                type="button"
                onClick={() => openRecovery("superadmin")}
                className="text-indigo-600 hover:text-indigo-800 underline transition-colors"
              >
                שחזור סופראדמין
              </button>
            </div>
          </form>
        </div>
      </div>

      {recoverOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100 relative text-right">
            <button
              type="button"
              onClick={() => setRecoverOpen(false)}
              className="absolute top-4 left-4 text-gray-400 hover:text-gray-700 text-xl"
            >
              <i className="fas fa-times"></i>
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center text-xl">
                <i className="fas fa-key"></i>
              </div>
              <div>
                <h3 className="text-xl font-black text-gray-900">שחזור גישה למערכת</h3>
                <p className="text-xs text-gray-500">שליחת קוד אימות ושם משתמש לטלגרם</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 bg-gray-100 p-1 rounded-xl mb-4">
              <button
                type="button"
                onClick={() => { setRecoverTab("tenant"); setRecoverStep("request"); setRecoverMsg(""); }}
                className={`py-2 rounded-lg text-xs font-bold transition-all ${recoverTab === "tenant" ? "bg-white text-indigo-700 shadow-sm" : "text-gray-600"}`}
              >
                מנהל ארגון / לקוח
              </button>
              <button
                type="button"
                onClick={() => { setRecoverTab("superadmin"); setRecoverStep("request"); setRecoverMsg(""); }}
                className={`py-2 rounded-lg text-xs font-bold transition-all ${recoverTab === "superadmin" ? "bg-white text-indigo-700 shadow-sm" : "text-gray-600"}`}
              >
                סופראדמין (בעל המערכת)
              </button>
            </div>

            {recoverStep === "request" && (
              <form onSubmit={handleRequestRecovery} className="space-y-3">
                {recoverTab === "tenant" ? (
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">אימייל, שם משתמש או טלפון:</label>
                    <Input
                      type="text"
                      value={recoverIdentifier}
                      onChange={(e) => setRecoverIdentifier(e.target.value)}
                      placeholder="admin@hotel.co.il / 050-..."
                      dir="ltr"
                    />
                  </div>
                ) : (
                  <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-900 space-y-1.5">
                    <div>
                      <strong>תזכורת התחברות מהירה:</strong> תמיד ניתן להתחבר גם עם שם המשתמש <code className="bg-white px-1.5 py-0.5 rounded font-mono font-bold" dir="ltr">superadmin</code> (וגם עם שם המשתמש המותאם אישית שהוגדר).
                    </div>
                    <div className="text-indigo-700">
                      לחיצה מטה תשלח את שם המשתמש הנוכחי + קוד אימות לטלגרם הסופראדמין שהוגדר.
                    </div>
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={recoverLoading}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl"
                >
                  {recoverLoading ? "שולח..." : "שלח קוד אימות לטלגרם"}
                </Button>
              </form>
            )}

            {recoverStep === "verify" && (
              <form onSubmit={handleVerifyReset} className="space-y-3">
                {recoverMsg && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold p-3 rounded-xl">
                    {recoverMsg}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">קוד אימות מטלגרם (6 ספרות):</label>
                  <Input
                    type="text"
                    value={recoverOtp}
                    onChange={(e) => setRecoverOtp(e.target.value)}
                    placeholder="123456"
                    className="font-mono text-center text-lg tracking-widest"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">סיסמה חדשה:</label>
                  <Input
                    type="password"
                    value={recoverNewPwd}
                    onChange={(e) => setRecoverNewPwd(e.target.value)}
                    placeholder="לפחות 4 תווים"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">אימות סיסמה חדשה:</label>
                  <Input
                    type="password"
                    value={recoverNewPwd2}
                    onChange={(e) => setRecoverNewPwd2(e.target.value)}
                    placeholder="הזן שוב"
                    dir="ltr"
                  />
                </div>
                <Button type="submit" disabled={recoverLoading} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl">
                  {recoverLoading ? "מעדכן..." : "עדכן סיסמה והתחבר"}
                </Button>
              </form>
            )}

            {recoverStep === "no_telegram" && (
              <div className="space-y-3 text-xs text-gray-700">
                <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-xl space-y-1.5">
                  <div className="font-bold">לא מוגדר ערוץ טלגרם לשחזור סופראדמין.</div>
                  <div>1. שם המשתמש <code className="bg-white px-1 rounded font-mono font-bold" dir="ltr">superadmin</code> תמיד פעיל.</div>
                  <div>2. הסיסמה מוגדרת ב-Vercel תחת <code className="bg-white px-1 rounded font-mono" dir="ltr">Settings → Environment Variables → SUPERADMIN_PASSWORD</code> (ברירת מחדל: <code className="bg-white px-1 rounded font-mono" dir="ltr">super123</code>).</div>
                  <div>3. מיד לאחר הכניסה ל-Superadmin, חבר טלגרם בלשונית <b>אבטחה ובדיקת עומס</b> לשחזור בלחיצת כפתור בעתיד.</div>
                </div>
                <form onSubmit={handleVerifyReset} className="space-y-2 border-t pt-3">
                  <div className="font-bold text-gray-800">יש לך מפתח שחזור שרת (<code dir="ltr">SUPERADMIN_RECOVERY_KEY</code>)?</div>
                  <Input
                    type="text"
                    value={recoverKey}
                    onChange={(e) => setRecoverKey(e.target.value)}
                    placeholder="Recovery Key"
                    dir="ltr"
                  />
                  <Input
                    type="password"
                    value={recoverNewPwd}
                    onChange={(e) => setRecoverNewPwd(e.target.value)}
                    placeholder="סיסמה חדשה"
                    dir="ltr"
                  />
                  <Input
                    type="password"
                    value={recoverNewPwd2}
                    onChange={(e) => setRecoverNewPwd2(e.target.value)}
                    placeholder="אימות סיסמה"
                    dir="ltr"
                  />
                  <Button type="submit" disabled={recoverLoading} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2.5 rounded-xl">
                    אפס עם Recovery Key
                  </Button>
                </form>
              </div>
            )}

            {recoverStep === "done" && (
              <div className="space-y-4 text-center py-2">
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-2xl text-sm font-bold">
                  {recoverMsg}
                </div>
                {recoveredUsername && (
                  <div className="text-xs text-gray-600">
                    שם המשתמש הוזן אוטומטית בשדה הכניסה: <code className="font-mono font-bold bg-gray-100 px-2 py-0.5 rounded" dir="ltr">{recoveredUsername}</code>
                  </div>
                )}
                <Button type="button" onClick={() => setRecoverOpen(false)} className="w-full bg-blue-600 text-white font-bold py-2.5 rounded-xl">
                  חזור למסך ההתחברות
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
