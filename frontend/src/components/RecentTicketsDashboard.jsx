import { useEffect, useState } from 'react'
import { Spinner } from './ui/Icons'

export default function RecentTicketsDashboard({ onSelectTicket }) {
  const [recentTickets, setRecentTickets] = useState([])
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/history/recent')
        if (!res.ok) throw new Error(`Failed to fetch recent tickets (${res.status})`)
        const data = await res.json()
        setRecentTickets(data)
      } catch (err) {
        console.error(err)
      } finally {
        setIsLoading(false)
      }
    }
    load()
  }, [])

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-1">
        <h3 className="text-lg font-semibold text-slate-700">
          👋 Welcome back! Jump into a recent ticket:
        </h3>
        <p className="text-sm text-slate-400">
          Pick up where you left off — click any ticket to reload it.
        </p>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="flex items-center gap-3 text-slate-500 py-10 justify-center bg-white rounded-2xl border border-slate-200 shadow-sm">
          <Spinner />
          <span className="text-sm">Loading recent tickets…</span>
        </div>
      )}

      {/* Empty state */}
      {!isLoading && recentTickets.length === 0 && (
        <div className="flex flex-col items-center justify-center h-48 rounded-2xl border-2 border-dashed border-slate-200 bg-white text-slate-400 gap-3">
          <span className="text-4xl">📭</span>
          <p className="text-sm font-medium">No tickets found yet. Fetch your first Jira ticket to get started.</p>
        </div>
      )}

      {/* Ticket grid */}
      {!isLoading && recentTickets.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {recentTickets.map((ticket) => (
            <button
              key={ticket.jira_ticket_id}
              onClick={() => onSelectTicket(ticket.jira_ticket_id)}
              className="text-left bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col gap-3 cursor-pointer hover:shadow-md hover:border-blue-500 transition-all group"
            >
              {/* Ticket ID badge */}
              <span className="inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold bg-sky-100 text-sky-700 w-fit group-hover:bg-blue-100 group-hover:text-blue-700 transition-colors">
                {ticket.jira_ticket_id}
              </span>

              {/* Title */}
              <p className="text-sm font-medium text-slate-700 leading-snug line-clamp-3">
                {ticket.title}
              </p>

              {/* CTA arrow */}
              <div className="mt-auto flex items-center gap-1 text-xs font-semibold text-slate-400 group-hover:text-blue-600 transition-colors">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
                Resume ticket
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

