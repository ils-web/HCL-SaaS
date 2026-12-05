"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

export type ModalIconVariant = "indigo" | "emerald" | "amber" | "rose" | "purple" | "blue"
export type ModalSize = "sm" | "md" | "lg" | "xl" | "2xl"

interface ModalProps {
  isOpen: boolean
  onClose: () => void
  title?: string
  subtitle?: string
  icon?: string
  iconVariant?: ModalIconVariant
  size?: ModalSize
  footer?: React.ReactNode
  closeOnBackdropClick?: boolean
  zIndexClass?: string
  children: React.ReactNode
  className?: string
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  "2xl": "max-w-6xl",
}

const ICON_VARIANT_CLASSES: Record<ModalIconVariant, string> = {
  indigo: "bg-indigo-50 text-indigo-600 border-indigo-200",
  emerald: "bg-emerald-50 text-emerald-600 border-emerald-200",
  amber: "bg-amber-50 text-amber-600 border-amber-200",
  rose: "bg-rose-50 text-rose-600 border-rose-200",
  purple: "bg-purple-50 text-purple-600 border-purple-200",
  blue: "bg-blue-50 text-blue-600 border-blue-200",
}

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  iconVariant = "indigo",
  size = "md",
  footer,
  closeOnBackdropClick = false,
  zIndexClass = "z-50",
  children,
  className,
}: ModalProps) {
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose

  const mouseDownOnBackdropRef = React.useRef(false)

  // Close on Escape key & lock body scroll (depends ONLY on isOpen to prevent re-running on SWR polls)
  React.useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current()
    }
    if (isOpen) {
      document.addEventListener("keydown", handleEsc)
      document.body.style.overflow = "hidden"
      document.documentElement.style.overflow = "hidden"
    }
    return () => {
      document.removeEventListener("keydown", handleEsc)
      document.body.style.overflow = ""
      document.documentElement.style.overflow = ""
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div
      className={cn(
        "fixed inset-0 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-sm transition-opacity print:hidden",
        zIndexClass
      )}
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (closeOnBackdropClick && mouseDownOnBackdropRef.current && e.target === e.currentTarget) {
          onCloseRef.current()
        }
        mouseDownOnBackdropRef.current = false
      }}
    >
      <div
        className={cn(
          "relative w-full max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-slate-200/90 animate-in fade-in zoom-in-95 duration-200 overflow-hidden",
          SIZE_CLASSES[size],
          className
        )}
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        {(title || subtitle || icon) && (
          <div className="px-6 py-4 bg-gradient-to-l from-slate-50 via-white to-slate-50/60 border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {icon && (
                <div
                  className={cn(
                    "w-10 h-10 rounded-xl flex items-center justify-center border shadow-2xs shrink-0 text-base",
                    ICON_VARIANT_CLASSES[iconVariant]
                  )}
                >
                  <i className={cn("fas", icon)}></i>
                </div>
              )}
              <div className="min-w-0">
                {title && (
                  <h2 className="text-lg sm:text-xl font-black text-slate-800 leading-snug truncate">
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="text-xs font-medium text-slate-500 mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onCloseRef.current()}
              className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center transition-colors shrink-0"
              aria-label="סגור"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        <div className="px-6 py-5 overflow-y-auto custom-scrollbar flex-1 min-h-0 text-slate-800">
          {children}
        </div>

        {footer && (
          <div className="px-6 py-4 bg-slate-50/95 border-t border-slate-200/80 flex items-center gap-3 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
