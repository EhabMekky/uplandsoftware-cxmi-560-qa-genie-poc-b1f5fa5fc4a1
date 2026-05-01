import { useState, useEffect } from 'react'
import { Spinner, RocketIcon } from './ui/Icons'

export default function BugReviewModal({ isOpen, onClose, draftData, onPush }) {
  const [title, setTitle]             = useState('')
  const [description, setDescription] = useState('')
  const [steps, setSteps]             = useState('')
  const [isPushing, setIsPushing]     = useState(false)

  // Sync local state whenever a new draft is received
  useEffect(() => {
    if (draftData) {
      setTitle(draftData.title ?? '')
      setDescription(draftData.description ?? '')
      setSteps(draftData.steps ?? '')
    }
  }, [draftData])

  if (!isOpen) return null

  const handlePush = async () => {
    setIsPushing(true)
    try {
      await onPush({ title, description, steps })
    } finally {
      setIsPushing(false)
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bug-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]">

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-red-100 text-red-600 text-base">🐛</span>
            <div>
              <h2 id="bug-modal-title" className="text-sm font-bold text-slate-800">Review AI-Drafted Bug</h2>
              <p className="text-xs text-slate-400 mt-0.5">Edit before pushing to Jira</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg p-1.5 transition-colors"
            aria-label="Close modal"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* ── Body ── */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          {/* Title */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Bug Title <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition"
              placeholder="Brief summary of the bug…"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Description</label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-700 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-y transition"
              placeholder="What was the expected vs. actual behaviour?"
            />
          </div>

          {/* Steps to Reproduce */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Steps to Reproduce</label>
            <textarea
              rows={5}
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-700 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-y transition font-mono"
              placeholder={'1. Navigate to…\n2. Click…\n3. Observe…'}
            />
          </div>
        </div>

        {/* ── Footer ── */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
          <button
            onClick={onClose}
            disabled={isPushing}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 border border-slate-300 hover:bg-slate-100 disabled:opacity-40 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handlePush}
            disabled={isPushing || !title.trim()}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            {isPushing ? (
              <>
                <Spinner />
                Pushing…
              </>
            ) : (
              <>
                <RocketIcon />
                Push to Jira
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

