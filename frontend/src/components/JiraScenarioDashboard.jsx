import { useState } from 'react'
import TestCaseSection from './TestCaseSection'
import RecentTicketsDashboard from './RecentTicketsDashboard'
import { Spinner, DeleteIcon } from './ui/Icons'

// ─────────────────────────────────────────────────────────────────────────────
// API helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Real API — GET /api/jira/ticket/{id} */
const fetchJira = async (id) => {
  const res = await fetch(`/api/jira/ticket/${encodeURIComponent(id)}`)
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err?.detail || `Failed to fetch ticket (${res.status})`)
  }
  return res.json() // { ticket_id, summary, description, acceptance_criteria }
}

/** Real API — POST /api/ai/generate-scenarios */
const generateScenariosApi = async (ticketData) => {
  const jira_description = [ticketData.description, ticketData.acceptance_criteria]
    .filter(Boolean)
    .join('\n\nAcceptance Criteria:\n')
  const res = await fetch('/api/ai/generate-scenarios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jira_summary: ticketData.summary,
      jira_description,
      attachment_ids: ticketData.attachment_ids ?? [],
    }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err?.detail || `AI generation failed (${res.status})`)
  }
  return res.json() // { scenarios: [{ title, description }] }
}

/**
 * Sync scenarios to DB:
 * - POST new ones (temp IDs)
 * - PATCH existing ones (numeric IDs already in DB)
 * - DELETE ones that were in DB but removed by the user
 *   (cascades to their test cases automatically)
 */
const syncScenarios = async (ticketId, scenarios, savedIds) => {
  const newScenarios = scenarios.filter((sc) => typeof sc.id !== 'number')
  const existingScenarios = scenarios.filter((sc) => typeof sc.id === 'number')
  const currentIds = new Set(existingScenarios.map((sc) => sc.id))
  const deletedIds = savedIds.filter((id) => !currentIds.has(id))

  // 1. Delete removed scenarios (cascade kills their test cases)
  await Promise.all(
    deletedIds.map((id) =>
      fetch(`/api/scenarios/${id}`, { method: 'DELETE' }).catch((e) =>
        console.error(`Failed to delete scenario ${id}:`, e)
      )
    )
  )

  // 2. PATCH existing ones (title / description edits)
  const updated = await Promise.all(
    existingScenarios.map(async (sc) => {
      const res = await fetch(`/api/scenarios/${sc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: sc.title, description: sc.description ?? '' }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.detail || `Update failed for scenario ${sc.id}`)
      }
      return res.json()
    })
  )

  // 3. POST brand-new ones
  let created = []
  if (newScenarios.length > 0) {
    const body = newScenarios.map(({ title, description }) => ({
      jira_ticket_id: ticketId,
      title,
      description: description ?? '',
    }))
    const res = await fetch('/api/scenarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err?.detail || `Save failed (${res.status})`)
    }
    created = await res.json()
  }

  // Return in original display order
  let createdIdx = 0
  return scenarios.map((sc) =>
    typeof sc.id === 'number'
      ? updated.find((u) => u.id === sc.id) ?? sc
      : created[createdIdx++]
  )
}

/** POST /api/jira/cache — persist full ticket data locally (fire-and-forget) */
const cacheTicketApi = (ticketData) => {
  fetch('/api/jira/cache', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jira_ticket_id: ticketData.ticket_id,
      summary: ticketData.summary,
      description: ticketData.description ?? '',
      description_html: ticketData.description_html ?? '',
      acceptance_criteria: ticketData.acceptance_criteria ?? '',
      attachment_ids: ticketData.attachment_ids ?? [],
    }),
  }).catch((err) => console.warn('Ticket cache failed (non-fatal):', err))
}

/** GET /api/jira/cache/{id} — load ticket from local DB, returns null if not cached */
const fetchCachedTicket = async (id) => {
  const res = await fetch(`/api/jira/cache/${encodeURIComponent(id)}`)
  if (!res.ok) return null
  return res.json()
}

/** GET /api/scenarios?jira_ticket_id={id} — load previously saved scenarios */
const fetchSavedScenarios = async (ticketId) => {
  const res = await fetch(`/api/scenarios?jira_ticket_id=${encodeURIComponent(ticketId)}`)
  if (!res.ok) return []
  return res.json()
}

/** GET /api/test-cases?scenario_id={id} — load saved test cases for a scenario */
const fetchSavedTestCases = async (scenarioId) => {
  const res = await fetch(`/api/test-cases?scenario_id=${scenarioId}`)
  if (!res.ok) return []
  const rows = await res.json()
  // Also fetch the most recently generated test data for each test case
  const withTestData = await Promise.all(
    rows.map(async (tc) => {
      const tdRes = await fetch(`/api/test-data?test_case_id=${tc.id}`)
      if (!tdRes.ok) return { ...tc, test_data: null }
      const tdRows = await tdRes.json()
      const latest = tdRows.length > 0 ? tdRows[tdRows.length - 1] : null
      return { ...tc, test_data: latest?.payload ?? null }
    })
  )
  return withTestData
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────


function Badge({ children, color = 'violet' }) {
  const colors = {
    violet: 'bg-violet-100 text-violet-700',
    emerald: 'bg-emerald-100 text-emerald-700',
    sky: 'bg-sky-100 text-sky-700',
  }
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[color]}`}>
      {children}
    </span>
  )
}


// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────

export default function JiraScenarioDashboard() {
  // ── State ──────────────────────────────────────────────────────────────────
  const [jiraId, setJiraId] = useState('')
  const [ticketData, setTicketData] = useState(null)
  const [scenarios, setScenarios] = useState([])
  const [selectedScenarioId, setSelectedScenarioId] = useState(null)
  const [saveStatus, setSaveStatus] = useState(null) // null | 'success' | 'error' | 'fetch-error'

  const [isFetchingJira, setIsFetchingJira] = useState(false)
  const [isGeneratingScenarios, setIsGeneratingScenarios] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  // Tracks which scenario IDs are currently persisted in the DB
  // Used to diff on save so deleted scenarios are removed from DB too
  const [savedScenarioIds, setSavedScenarioIds] = useState([])

  // Map of scenarioId → test-case array so data persists across scenario switches
  const [testCasesByScenario, setTestCasesByScenario] = useState({})

  const updateTestCasesForScenario = (scenarioId, updaterOrValue) => {
    setTestCasesByScenario((prev) => ({
      ...prev,
      [scenarioId]: typeof updaterOrValue === 'function'
        ? updaterOrValue(prev[scenarioId] ?? [])
        : updaterOrValue,
    }))
  }

  // Derive selected scenario from scenarios array to avoid stale refs
  const selectedScenario = scenarios.find((sc) => sc.id === selectedScenarioId) ?? null

  // Jira context string passed to TestCaseSection for AI test-case generation
  const jiraContext = ticketData
    ? [ticketData.summary, ticketData.description, ticketData.acceptance_criteria]
        .filter(Boolean)
        .join('\n\n')
    : ''

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleFetchJira = async () => {
    if (!jiraId.trim()) return
    setIsFetchingJira(true)
    setTicketData(null)
    setScenarios([])
    setSelectedScenarioId(null)
    setSaveStatus(null)
    setTestCasesByScenario({})
    setSavedScenarioIds([])
    try {
      const data = await fetchJira(jiraId.trim().toUpperCase())
      setTicketData(data)
    } catch (err) {
      setSaveStatus('fetch-error')
      console.error(err)
    } finally {
      setIsFetchingJira(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') handleFetchJira()
  }

  const handleGenerateScenarios = async () => {
    if (!ticketData) return
    setIsGeneratingScenarios(true)
    setScenarios([])
    setSelectedScenarioId(null)
    setSaveStatus(null)
    setTestCasesByScenario({})
    try {
      const result = await generateScenariosApi(ticketData)
      const withIds = result.scenarios.map((sc, i) => ({
        ...sc,
        id: `temp-${i}-${Date.now()}`,
      }))
      setScenarios(withIds)
    } catch (err) {
      setSaveStatus('ai-error')
      console.error(err)
    } finally {
      setIsGeneratingScenarios(false)
    }
  }

  const handleScenarioChange = (id, field, value) => {
    setScenarios((prev) =>
      prev.map((sc) => (sc.id === id ? { ...sc, [field]: value } : sc)),
    )
    setSaveStatus(null)
  }

  const handleAddManualScenario = () => {
    setScenarios((prev) => [
      ...prev,
      { id: `temp-${Date.now()}`, title: 'New Custom Scenario', description: '' },
    ])
    setSaveStatus(null)
  }

  const handleDeleteScenario = (id) => {
    setScenarios((prev) => prev.filter((sc) => sc.id !== id))
    if (selectedScenarioId === id) setSelectedScenarioId(null)
    setSaveStatus(null)
  }

  const handleSaveScenarios = async () => {
    setIsSaving(true)
    setSaveStatus(null)
    try {
      const saved = await syncScenarios(ticketData.ticket_id, scenarios, savedScenarioIds)
      setScenarios(saved)
      setSavedScenarioIds(saved.map((sc) => sc.id))
      cacheTicketApi(ticketData)
      setSaveStatus('success')
    } catch (err) {
      setSaveStatus('error')
      console.error(err)
    } finally {
      setIsSaving(false)
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      {/* ── Page section header ─────────────────────────────────────────── */}
      <div className="flex items-center gap-2 mb-6">
        <Badge color="violet">Step 1</Badge>
        <h2 className="text-lg font-semibold text-slate-700">Ticket Fetch &amp; Scenario Generation</h2>
      </div>

      {/* ── Two-column grid ─────────────────────────────────────────────── */}
      <div className="grid grid-cols-12 gap-8 items-start">

        {/* ════════════════════════════════════════════════════════════════
            LEFT COLUMN — Context Area (sticky)
        ════════════════════════════════════════════════════════════════ */}
        <div className="col-span-12 lg:col-span-4 sticky top-6 flex flex-col gap-6">

          {/* ── Jira ID search ─────────────────────────────────────────── */}
          <section aria-label="Fetch Jira ticket" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
            <label htmlFor="jira-id" className="block text-sm font-medium text-slate-600 mb-2">
              Jira Ticket ID
            </label>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <span className="absolute inset-y-0 left-3 flex items-center text-slate-400 pointer-events-none">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a4 4 0 11-8 0 4 4 0 018 0zM17 17l-3.5-3.5" />
                  </svg>
                </span>
                <input
                  id="jira-id"
                  type="text"
                  placeholder="e.g. PROJ-1234"
                  value={jiraId}
                  onChange={(e) => setJiraId(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={isFetchingJira}
                  className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-violet-500 disabled:bg-slate-50 disabled:text-slate-400 transition"
                />
              </div>
              <button
                onClick={handleFetchJira}
                disabled={isFetchingJira || !jiraId.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-medium hover:bg-violet-700 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {isFetchingJira ? (
                  <>
                    <Spinner />
                    Fetching…
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3" />
                    </svg>
                    Fetch Requirements
                  </>
                )}
              </button>
            </div>
            {!ticketData && !isFetchingJira && saveStatus !== 'fetch-error' && (
              <p className="mt-3 text-xs text-slate-400">Enter a valid Jira ticket ID and click "Fetch Requirements" to begin.</p>
            )}
            {saveStatus === 'fetch-error' && (
              <p className="mt-3 text-xs text-red-500 font-medium">⚠ Could not fetch ticket. Check the ID and make sure the backend is running.</p>
            )}
            {saveStatus === 'ai-error' && (
              <p className="mt-3 text-xs text-red-500 font-medium">⚠ AI scenario generation failed. Check the backend logs or API key.</p>
            )}
          </section>

          {/* ── Ticket details card ────────────────────────────────────── */}
          {(isFetchingJira || ticketData) && (
            <section aria-label="Jira ticket details" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4">
              {isFetchingJira ? (
                <div className="flex items-center gap-3 text-slate-500 py-4">
                  <Spinner />
                  <span className="text-sm">Fetching ticket from Jira…</span>
                </div>
              ) : ticketData && (
                <>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge color="sky">{ticketData.ticket_id}</Badge>
                        <span className="text-xs text-slate-400">Jira Story</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-800 leading-snug">
                        {ticketData.summary}
                      </h3>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Description</p>
                    <div
                      className="bg-slate-50 rounded-lg p-4 border border-slate-100 overflow-x-auto [&_img]:max-w-full [&_img]:h-auto [&_a]:break-all"
                      dangerouslySetInnerHTML={{ __html: ticketData.description_html || ticketData.description }}
                    />
                  </div>

                  {ticketData.acceptance_criteria && (
                    <div>
                      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Acceptance Criteria</p>
                      <p className="text-sm text-slate-600 leading-relaxed bg-slate-50 rounded-lg p-4 border border-slate-100 whitespace-pre-line max-w-prose">
                        {ticketData.acceptance_criteria}
                      </p>
                    </div>
                  )}

                  <p className="text-xs text-slate-400 pt-2 border-t border-slate-100">
                    Requirements loaded. Use the workspace on the right to generate test scenarios.
                  </p>
                </>
              )}
            </section>
          )}
        </div>
        {/* END LEFT COLUMN */}

        {/* ════════════════════════════════════════════════════════════════
            RIGHT COLUMN — Workspace Area
        ════════════════════════════════════════════════════════════════ */}
        <div className="col-span-12 lg:col-span-8 flex flex-col gap-6">

          {/* ── Generate Scenarios button bar ─────────────────────────── */}
          {ticketData && !isFetchingJira && (
            <div className="flex items-center justify-between bg-white rounded-2xl shadow-sm border border-slate-200 px-6 py-4">
              <p className="text-sm text-slate-500">
                {scenarios.length > 0
                  ? `${scenarios.length} scenario${scenarios.length !== 1 ? 's' : ''} generated. You can regenerate or add more below.`
                  : 'Ready to generate test scenarios from the loaded requirements.'}
              </p>
              <button
                onClick={handleGenerateScenarios}
                disabled={isGeneratingScenarios}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {isGeneratingScenarios ? (
                  <>
                    <Spinner />
                    Generating…
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.347.347a3.002 3.002 0 01-.765 1.897L13 20H11l-.962-1.12a3.002 3.002 0 01-.765-1.897l-.347-.347z" />
                    </svg>
                    Generate Scenarios
                  </>
                )}
              </button>
            </div>
          )}

          {/* ── Recent Tickets dashboard (no ticket active yet) ───────── */}
          {!ticketData && !isFetchingJira && (
            <RecentTicketsDashboard
              onSelectTicket={async (id) => {
                const upper = id.toUpperCase()
                setJiraId(upper)
                setIsFetchingJira(true)
                setTicketData(null)
                setScenarios([])
                setSelectedScenarioId(null)
                setSaveStatus(null)
                setTestCasesByScenario({})
                try {
                  // Try local cache first — no Jira API call needed
                  const cached = await fetchCachedTicket(upper)
                  const data = cached ?? await fetchJira(upper)
                  setTicketData(data)

                  // Load saved scenarios + test cases in parallel
                  const savedScenarios = await fetchSavedScenarios(upper)
                  if (savedScenarios.length > 0) {
                    setScenarios(savedScenarios)
                    setSavedScenarioIds(savedScenarios.map((sc) => sc.id))
                    const testCaseResults = await Promise.all(
                      savedScenarios.map((sc) => fetchSavedTestCases(sc.id))
                    )
                    const byScenario = {}
                    savedScenarios.forEach((sc, i) => { byScenario[sc.id] = testCaseResults[i] })
                    setTestCasesByScenario(byScenario)
                  }
                } catch (err) {
                  setSaveStatus('fetch-error')
                  console.error(err)
                } finally {
                  setIsFetchingJira(false)
                }
              }}
            />
          )}

          {/* ── Scenarios master-detail grid ───────────────────────────── */}
          {(isGeneratingScenarios || scenarios.length > 0) && (
            <>
              {/* Section header */}
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                  Generated Scenarios
                  {scenarios.length > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full bg-emerald-100 text-emerald-700 text-xs font-bold w-5 h-5">
                      {scenarios.length}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-400">Click a scenario to view or generate test cases.</p>
              </div>

              {isGeneratingScenarios ? (
                <div className="flex items-center gap-3 text-slate-500 py-10 justify-center bg-white rounded-2xl border border-slate-200 shadow-sm">
                  <Spinner />
                  <span className="text-sm">AI is generating scenarios…</span>
                </div>
              ) : (
                <div className="grid grid-cols-12 gap-6 items-start">

                  {/* ── Scenario master list (col-span-4) ──────────────── */}
                  <div className="col-span-12 lg:col-span-4 flex flex-col gap-3">
                    {scenarios.map((sc, idx) => {
                      const isActive = selectedScenarioId === sc.id
                      return (
                        <div
                          key={sc.id}
                          onClick={() => setSelectedScenarioId(sc.id)}
                          className={`group relative rounded-xl border bg-white p-4 cursor-pointer transition-all
                            ${isActive
                              ? 'border-blue-500 ring-2 ring-blue-400 shadow-md bg-blue-50/40'
                              : 'border-slate-200 hover:border-violet-300 hover:bg-violet-50/20 shadow-sm'
                            }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <Badge color={isActive ? 'sky' : 'violet'}>Scenario {idx + 1}</Badge>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDeleteScenario(sc.id) }}
                              title="Delete scenario"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            >
                              <DeleteIcon />
                              <span className="sr-only sm:not-sr-only">Delete</span>
                            </button>
                          </div>

                          <input
                            type="text"
                            value={sc.title}
                            aria-label={`Scenario ${idx + 1} title`}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleScenarioChange(sc.id, 'title', e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-400 focus:border-violet-400 bg-transparent hover:bg-white transition mb-2"
                          />

                          <textarea
                            rows={2}
                            value={sc.description}
                            aria-label={`Scenario ${idx + 1} description`}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleScenarioChange(sc.id, 'description', e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-500 leading-relaxed focus:outline-none focus:ring-2 focus:ring-violet-400 focus:border-violet-400 bg-transparent hover:bg-white resize-none transition"
                          />

                          <div className={`mt-3 text-xs font-semibold flex items-center gap-1 transition-colors ${isActive ? 'text-blue-600' : 'text-slate-400 group-hover:text-violet-600'}`}>
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                            </svg>
                            {isActive ? 'Viewing test cases' : 'View test cases'}
                          </div>
                        </div>
                      )
                    })}

                    <button
                      onClick={handleAddManualScenario}
                      className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl border-2 border-dashed border-slate-300 text-sm font-medium text-slate-500 hover:border-violet-400 hover:text-violet-600 hover:bg-violet-50/30 transition-all"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                      </svg>
                      Add Scenario
                    </button>
                  </div>

                  {/* ── Detail panel (col-span-8) ───────────────────────── */}
                  <div className="col-span-12 lg:col-span-8">
                    {selectedScenario ? (
                      <TestCaseSection
                        scenarioId={selectedScenario.id}
                        scenarioTitle={selectedScenario.title}
                        scenarioDescription={selectedScenario.description ?? ''}
                        jiraContext={jiraContext}
                        jiraTicketId={ticketData?.ticket_id ?? ''}
                        testCases={testCasesByScenario[selectedScenario.id] ?? []}
                        onTestCasesChange={(updater) => updateTestCasesForScenario(selectedScenario.id, updater)}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center h-64 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 text-slate-400 gap-3">
                        <span className="text-4xl">👈</span>
                        <p className="text-sm font-medium">Select a scenario to view or generate test cases.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ── Save scenarios bar ───────────────────────────────── */}
              {scenarios.length > 0 && (
                <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                  <div>
                    {saveStatus === 'success' && (
                      <div className="flex items-center gap-1.5 text-emerald-600 text-sm font-medium">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                        Scenarios saved successfully!
                      </div>
                    )}
                    {saveStatus === 'error' && (
                      <div className="flex items-center gap-1.5 text-red-500 text-sm font-medium">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                        Save failed. Please try again.
                      </div>
                    )}
                  </div>
                  <button
                    onClick={handleSaveScenarios}
                    disabled={isSaving || scenarios.length === 0}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-medium hover:bg-violet-700 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {isSaving ? (
                      <>
                        <Spinner />
                        Saving…
                      </>
                    ) : (
                      <>
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                        </svg>
                        Save Scenarios
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}

        </div>
        {/* END RIGHT COLUMN */}

      </div>
      {/* END GRID */}
    </>
  )
}

