"use client"

import * as React from "react"
import { TaskCard, type Task } from "@/components/ui/TaskCard"

interface AdminTaskTableProps {
  activeTabs: string[]
  tasks: Task[]
  currentTab: string
  setCurrentTab: (tab: string) => void
  loading: boolean
  filtered: Task[]
  viewMode: "table" | "cards"
  selectedTasks: Set<string>
  handleToggleCheck: (id: string) => void
  handleApprove: (id: string) => void
  handleReturnToOpen: (id: string) => void
  teams: any[]
  handleTeamChange: (taskId: string, teamId: string) => void
  handleEditDefect: (id: string) => void
  handleDelete: (id: string) => void
}

export function AdminTaskTable({
  activeTabs,
  tasks,
  currentTab,
  setCurrentTab,
  loading,
  filtered,
  viewMode,
  selectedTasks,
  handleToggleCheck,
  handleApprove,
  handleReturnToOpen,
  teams,
  handleTeamChange,
  handleEditDefect,
  handleDelete,
}: AdminTaskTableProps) {
  const [visibleCount, setVisibleCount] = React.useState(50)

  React.useEffect(() => {
    setVisibleCount(50)
  }, [currentTab])

  const visibleTasks = React.useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])

  return (
    <>
      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar" dir="rtl">
        <button
          onClick={() => setCurrentTab("ALL")}
          className={`relative px-6 py-3 rounded-xl font-black text-sm whitespace-nowrap transition-all shadow-sm ${
            currentTab === "ALL" 
              ? "bg-blue-600 text-white shadow-md transform -translate-y-0.5" 
              : "bg-white text-gray-600 hover:bg-gray-50 border border-gray-200"
          }`}
        >
          הכל ({tasks.filter(t => t.status !== "סגור").length})
          {tasks.some(t => t.status === "פתוח") && (
            <span className="absolute top-1 right-1 flex h-3 w-3 -mt-1 -mr-1">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
            </span>
          )}
        </button>

        {activeTabs.map(tab => {
          const isQrTab = tab === "QR";
          const tabOpenCount = tasks.filter(t => (isQrTab ? (t.sheet === "QR" || t.isQr) : t.sheet === tab) && t.status !== "סגור").length;
          const hasNewTasks = tasks.some(t => (isQrTab ? (t.sheet === "QR" || t.isQr) : t.sheet === tab) && t.status === "פתוח");
          return (
          <button
            key={tab}
            onClick={() => setCurrentTab(tab)}
            className={`relative px-6 py-3 rounded-xl font-black text-sm whitespace-nowrap transition-all shadow-sm ${
              currentTab === tab 
                ? (isQrTab ? "bg-purple-600 text-white shadow-md transform -translate-y-0.5" : "bg-blue-600 text-white shadow-md transform -translate-y-0.5")
                : (isQrTab ? "bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-300 font-black" : "bg-white text-gray-600 hover:bg-gray-50 border border-gray-200")
            }`}
          >
            {isQrTab && <i className="fas fa-qrcode ml-1.5"></i>}
            {tab.replace(/_/g, " ")} ({tabOpenCount})
            {hasNewTasks && (
              <span className="absolute top-1 right-1 flex h-3 w-3 -mt-1 -mr-1">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
              </span>
            )}
          </button>
        )})}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-4"></div>
          <p className="text-gray-500 font-bold">טוען נתונים...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-2xl border border-dashed border-gray-300">
          <p className="text-gray-500 font-bold text-lg">אין משימות להצגה</p>
        </div>
      ) : viewMode === "table" ? (
        <div className="overflow-x-auto bg-white rounded-2xl shadow-sm border border-gray-200 min-h-[600px]">
          <table className="w-full text-right border-collapse">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="p-3 text-gray-500 font-bold w-12 text-center"><i className="fas fa-check-square"></i></th>
                <th className="p-3 text-gray-500 font-bold">תאריך</th>
                <th className="p-3 text-gray-500 font-bold">מחלקה</th>
                <th className="p-3 text-gray-500 font-bold text-indigo-700">חדר</th>
                <th className="p-3 text-gray-500 font-bold">מערכת / ליקוי</th>
                <th className="p-3 text-gray-500 font-bold">הערות</th>
                <th className="p-3 text-gray-500 font-bold">סטטוס</th>
                <th className="p-3 text-gray-500 font-bold text-orange-900">עובד</th>
                <th className="p-3 text-gray-500 font-bold text-center">פעולה</th>
              </tr>
            </thead>
            <tbody>
              {visibleTasks.map(task => {
                const isCompleted = task.status === "הושלם"
                const isPrinted = task.status === "בעבודה" || task.status === "מודפס"
                const isQr = Boolean(
                  task.isQr ||
                  task.sheet === 'QR' ||
                  task.dept === 'QR' ||
                  task.defect?.includes("דיווח") ||
                  task.defect?.includes("תקלה חדשה") ||
                  task.inspector?.includes("(QR)") ||
                  task.inspector?.includes("צוות")
                )
                let displayDept = task.dept
                let displayRoom = task.room
                if (task.dept === "QR" && task.room?.includes(" / ")) {
                  const parts = task.room.split(" / ")
                  displayDept = parts[0]
                  displayRoom = parts.slice(1).join(" / ")
                }
                const rowClass = isCompleted 
                  ? "bg-green-50/50" 
                  : (isPrinted ? "bg-orange-50/30" : (isQr ? "bg-purple-50/80 border-r-4 border-r-purple-600 font-medium" : ""))

                return (
                  <tr key={task.id} className={`border-b border-gray-100 hover:bg-gray-50 transition-colors ${rowClass}`}>
                    <td className="p-3 text-center">
                      <input 
                        type="checkbox" 
                        className="w-5 h-5 rounded border-gray-300 text-indigo-600 cursor-pointer"
                        checked={selectedTasks.has(task.id)}
                        onChange={() => handleToggleCheck(task.id)}
                      />
                    </td>
                    <td className="p-3 text-xs text-gray-500 whitespace-nowrap">{task.dateStr}</td>
                    <td className="p-3 font-bold text-sm">{displayDept}</td>
                    <td className="p-3 font-bold text-indigo-700 text-sm">{displayRoom}</td>
                    <td className="p-3 font-bold text-sm text-gray-900">
                      {isQr && (
                        <span className="inline-flex items-center gap-1 bg-gradient-to-r from-purple-600 to-pink-600 text-white text-[11px] font-black px-2 py-0.5 rounded-md shadow-sm ml-2 animate-pulse">
                          <i className="fas fa-qrcode text-[10px]"></i> QR
                        </span>
                      )}
                      {task.defect}
                    </td>
                    <td className="p-3 text-gray-600 text-sm max-w-[220px]">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate" title={task.comment || ''}>{task.comment || ''}</span>
                        <button
                          type="button"
                          onClick={() => handleEditDefect(task.id)}
                          className="text-gray-400 hover:text-indigo-600 p-1 shrink-0 transition-colors"
                          title="ערוך הערה"
                        >
                          <i className="fas fa-pen text-xs"></i>
                        </button>
                      </div>
                    </td>
                    <td className="p-3">
                      {isCompleted ? (
                        <span className="text-green-700 font-bold text-xs bg-green-200 px-2 py-1 rounded"><i className="fas fa-check-double"></i> טיפול הושלם</span>
                      ) : isPrinted ? (
                        <span className="text-orange-700 font-bold text-xs bg-orange-100 px-2 py-1 rounded flex items-center gap-1 w-max">
                          {task.isSentToApp ? <i className="fas fa-mobile-alt text-blue-600"></i> : <i className="fas fa-print text-orange-600"></i>}
                          בביצוע
                        </span>
                      ) : (
                        <span className="text-green-700 font-bold text-xs bg-green-100 px-2 py-1 rounded">פתוח</span>
                      )}
                    </td>
                    <td className="p-3 font-bold text-xs text-orange-900">{task.worker || ''}</td>
                    <td className="p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {isCompleted ? (
                          <>
                            <button onClick={() => handleApprove(task.id)} className="bg-green-500 text-white px-2.5 py-1 rounded-lg font-bold text-xs hover:bg-green-600"><i className="fas fa-check"></i> אישור סופי</button>
                            <button onClick={() => handleReturnToOpen(task.id)} className="bg-orange-500 text-white px-2.5 py-1 rounded-lg font-bold text-xs hover:bg-orange-600"><i className="fas fa-undo-alt"></i> החזר לתיקון</button>
                          </>
                        ) : (
                          <>
                            <button onClick={() => handleApprove(task.id)} className="bg-blue-50 text-blue-600 border border-blue-500 px-2.5 py-1 rounded-lg font-bold text-xs hover:bg-blue-100"><i className="fas fa-check"></i> סגור</button>
                            {isPrinted && (
                              <button onClick={() => handleReturnToOpen(task.id)} className="bg-orange-50 text-orange-700 border border-orange-300 px-2.5 py-1 rounded-lg font-bold text-xs hover:bg-orange-100"><i className="fas fa-undo-alt"></i> החזר/שנה</button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(task.id)}
                          className="bg-red-50 text-red-600 border border-red-200 px-2 py-1 rounded-lg font-bold text-xs hover:bg-red-100 transition-colors"
                          title="מחק משימה"
                        >
                          <i className="fas fa-trash-alt"></i>
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col gap-4 w-full min-h-[600px]">
          {visibleTasks.map(task => (
            <TaskCard
              key={task.id}
              task={task}
              checked={selectedTasks.has(task.id)}
              onToggleCheck={handleToggleCheck}
              onApprove={handleApprove}
              onReturnToOpen={handleReturnToOpen}
              teams={teams}
              onChangeTeam={handleTeamChange}
              onEditDefect={handleEditDefect}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {!loading && filtered.length > visibleCount && (
        <div className="mt-4 bg-white p-4 rounded-2xl border border-gray-200 shadow-xs flex flex-wrap items-center justify-between gap-3" dir="rtl">
          <span className="text-xs font-bold text-gray-600">
            מציג {visibleTasks.length} מתוך {filtered.length} משימות
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setVisibleCount(c => c + 50)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-colors shadow-xs"
            >
              הצג עוד 50
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(filtered.length)}
              className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold transition-colors border border-gray-200"
            >
              הצג הכל ({filtered.length})
            </button>
          </div>
        </div>
      )}
    </>
  )
}
