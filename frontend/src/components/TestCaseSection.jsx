import { useState } from 'react'
import BugReviewModal from './BugReviewModal'
import { Spinner, DeleteIcon, DataIcon } from './ui/Icons'

// ─────────────────────────────────────────────────────────────────────────────
// Real API helpers
// ─────────────────────────────────────────────────────────────────────────────

/** POST /api/ai/generate-test-cases */
const generateTestCasesApi = async (scenarioTitle, scenarioDescription, jiraContext) => {
  const res = await fetch('/api/ai/generate-test-cases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scenario_title: scenarioTitle,
      scenario_description: scenarioDescription ?? '',
      jira_context: jiraContext,
    }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err?.detail || `Test case generation failed (${res.status})`)
  }
  return res.json() // { test_cases: [{ title, type, steps, expected_result }] }
}

/** POST /api/ai/generate-test-data */
const generateTestDataApi = async (testCase) => {
  const res = await fetch('/api/ai/generate-test-data', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      test_case_title: testCase.title,
      steps: testCase.steps ?? '',
      expected_result: testCase.expected_result ?? '',
    }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err?.detail || `Test data generation failed (${res.status})`)
  }
  return res.json() // { dataset_name, payload }
}

/** POST /api/test-cases  body: [{ scenario_id, title, type, steps, expected_result, actual_result, status }] */
const saveTestCasesApi = async (scenarioId, testCases) => {
  // Split into new (temp string id) vs already-saved (numeric id)
  const newCases = testCases.filter((tc) => typeof tc.id !== 'number')
  const existingCases = testCases.filter((tc) => typeof tc.id === 'number')

  const toPayload = ({ title, type, steps, expected_result, actual_result, status }) => ({
    title,
    type,
    steps: steps ?? '',
    expected_result: expected_result ?? '',
    actual_result: actual_result ?? '',
    status: status ?? 'Not Run',
  })

  // POST new ones in bulk
  let created = []
  if (newCases.length > 0) {
    const body = newCases.map((tc) => ({ scenario_id: scenarioId, ...toPayload(tc) }))
    const res = await fetch('/api/test-cases', {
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

  // PATCH existing ones individually
  const updated = await Promise.all(
    existingCases.map(async (tc) => {
      const res = await fetch(`/api/test-cases/${tc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toPayload(tc)),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.detail || `Update failed for TC ${tc.id} (${res.status})`)
      }
      return res.json()
    })
  )

  // Return merged array in original order
  let createdIdx = 0
  return testCases.map((tc) =>
    typeof tc.id === 'number' ? updated.find((u) => u.id === tc.id) ?? tc : created[createdIdx++]
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Bug / Jira real API helpers
// ─────────────────────────────────────────────────────────────────────────────

/** POST /api/bugs — save a bug draft to the database and return the saved record */
const saveBugDraftApi = async ({ testCaseId, jiraTicketId, title, description, stepsToReproduce }) => {
  const res = await fetch('/api/bugs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      test_case_id: testCaseId,
      jira_ticket_id: jiraTicketId,
      title,
      description,
      steps_to_reproduce: stepsToReproduce,
    }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err?.detail || `Failed to save bug draft (${res.status})`)
  }
  return res.json() // { id, title, description, steps_to_reproduce, push_status, … }
}

/** PATCH /api/bugs/{id}/push — apply edits + push to Jira, returns { status, jira_key } */
const pushBugToJiraApi = async (bugId, { title, description, stepsToReproduce }) => {
  const res = await fetch(`/api/bugs/${bugId}/push`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, description, steps_to_reproduce: stepsToReproduce }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err?.detail || `Jira push failed (${res.status})`)
  }
  return res.json() // { status: "success", jira_key: "AMF-XXXXX" }
}


// ─────────────────────────────────────────────────────────────────────────────
// Status styles map (full strings for Tailwind JIT)
// ─────────────────────────────────────────────────────────────────────────────

const STATUS_STYLES = {
  'Not Run': 'bg-white border-gray-200',
  Passed:   'bg-green-50 border-green-500',
  Failed:   'bg-red-50 border-red-500',
  Blocked:  'bg-orange-50 border-orange-500',
}

const STATUS_SELECT_STYLES = {
  'Not Run': 'text-slate-600 bg-white border-slate-300',
  Passed:   'text-green-700 bg-green-50 border-green-400',
  Failed:   'text-red-700 bg-red-50 border-red-400',
  Blocked:  'text-orange-700 bg-orange-50 border-orange-400',
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

const TYPE_STYLES = {
  Positive: 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300',
  Negative: 'bg-red-100 text-red-600 ring-1 ring-red-300',
  Edge:     'bg-purple-100 text-purple-700 ring-1 ring-purple-300',
}

function TypeBadge({ type }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        TYPE_STYLES[type] ?? 'bg-slate-100 text-slate-600'
      }`}
    >
      {type}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────

export default function TestCaseSection({ scenarioId, scenarioTitle, scenarioDescription, jiraContext, jiraTicketId, testCases, onTestCasesChange }) {
  const [isGenerating, setIsGenerating] = useState(false)
  const [isSaving, setIsSaving]         = useState(false)
  const [saveStatus, setSaveStatus]     = useState(null) // null | 'success' | 'error'
  const [loadingData, setLoadingData]   = useState({})   // { [tcId]: boolean }
  const [isDraftingBug, setIsDraftingBug] = useState(false)
  const [draftingBugTcId, setDraftingBugTcId] = useState(null) // track which card is drafting
  const [isModalOpen, setIsModalOpen]   = useState(false)
  const [currentDraft, setCurrentDraft] = useState(null)
  const [currentBugId, setCurrentBugId] = useState(null) // DB id of the saved bug draft
  const [toastMessage, setToastMessage] = useState(null)

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleGenerate = async () => {
    setIsGenerating(true)
    onTestCasesChange([])
    setSaveStatus(null)
    try {
      const result = await generateTestCasesApi(scenarioTitle, scenarioDescription, jiraContext)
      const withMeta = result.test_cases.map((tc, i) => ({
        ...tc,
        id: `temp-${i}-${Date.now()}`,
        actual_result: '',
        status: 'Not Run',
        test_data: null,
      }))
      onTestCasesChange(withMeta)
    } catch (err) {
      setSaveStatus('ai-error')
      console.error(err)
    } finally {
      setIsGenerating(false)
    }
  }

  const handleChange = (id, field, value) => {
    onTestCasesChange((prev) =>
      prev.map((tc) => (tc.id === id ? { ...tc, [field]: value } : tc)),
    )
    setSaveStatus(null)
  }

  const handleStatusChange = (id, newStatus) => {
    onTestCasesChange((prev) =>
      prev.map((tc) => (tc.id === id ? { ...tc, status: newStatus } : tc)),
    )
    setSaveStatus(null)
  }

  const handleDraftBug = async (tc) => {
    // Guard: test case must be saved to DB first (has a numeric id)
    if (typeof tc.id !== 'number') {
      setSaveStatus('save-scenarios-first')
      return
    }
    setIsDraftingBug(true)
    setDraftingBugTcId(tc.id)
    try {
      const testDataSection = tc.test_data
        ? `\n\nTest Data Used:\n${tc.test_data}`
        : ''
      const draft = {
        title: `Bug: ${tc.title}`,
        description: `Expected Result:\n${tc.expected_result ?? 'N/A'}\n\nActual Result:\n${tc.actual_result ?? 'N/A'}${testDataSection}`,
        steps: tc.steps ?? '',
      }
      const saved = await saveBugDraftApi({
        testCaseId: tc.id,
        jiraTicketId: jiraTicketId || '',
        title: draft.title,
        description: draft.description,
        stepsToReproduce: draft.steps,
      })
      setCurrentBugId(saved.id)
      setCurrentDraft(draft)
      setIsModalOpen(true)
    } catch (err) {
      console.error('Failed to save bug draft:', err)
      setSaveStatus('draft-error')
    } finally {
      setIsDraftingBug(false)
      setDraftingBugTcId(null)
    }
  }

  const handlePushBug = async (bugData) => {
    try {
      const data = await pushBugToJiraApi(currentBugId, {
        title: bugData.title,
        description: bugData.description,
        stepsToReproduce: bugData.steps,
      })
      const jiraBaseUrl = import.meta.env.VITE_JIRA_BASE_URL ?? 'https://uplandsoftware.atlassian.net'
      const jiraUrl = `${jiraBaseUrl}/browse/${data.jira_key}`
      setIsModalOpen(false)
      setToastMessage(
        <span>
          ✅ Bug successfully pushed to Jira:{' '}
          <a
            href={jiraUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold underline text-blue-600 hover:text-blue-800"
          >
            {data.jira_key}
          </a>
        </span>
      )
      setTimeout(() => setToastMessage(null), 5000)
    } catch (err) {
      console.error('Jira push failed:', err)
      setIsModalOpen(false)
      setToastMessage(<span>❌ Push failed: {err.message}</span>)
      setTimeout(() => setToastMessage(null), 5000)
    }
  }

  const handleGenerateData = async (id) => {
    const tc = testCases.find((t) => t.id === id)
    if (!tc) return
    setLoadingData((prev) => ({ ...prev, [id]: true }))
    try {
      const result = await generateTestDataApi(tc)
      onTestCasesChange((prev) =>
        prev.map((t) => (t.id === id ? { ...t, test_data: result.payload } : t)),
      )
      // Persist to DB if the test case is already saved (numeric id)
      if (typeof id === 'number') {
        await saveTestDataApi(id, result.dataset_name, result.payload)
      }
    } catch (err) {
      console.error('Test data generation failed:', err)
    } finally {
      setLoadingData((prev) => ({ ...prev, [id]: false }))
    }
  }

  const handleAddManualTestCase = () => {
    onTestCasesChange((prev) => [
      ...prev,
      {
        id: `temp-${Date.now()}`,
        title: 'New Custom Test Case',
        type: 'Positive',
        steps: '',
        expected_result: '',
        actual_result: '',
        status: 'Not Run',
        test_data: null,
      },
    ])
    setSaveStatus(null)
  }

  const handleDelete = async (id) => {
    // Immediately remove from DB if already saved
    if (typeof id === 'number') {
      await deleteTestCaseApi(id)
    }
    onTestCasesChange((prev) => prev.filter((tc) => tc.id !== id))
    setSaveStatus(null)
  }

  const handleSave = async () => {
    if (typeof scenarioId !== 'number') {
      setSaveStatus('save-scenarios-first')
      return
    }
    setIsSaving(true)
    setSaveStatus(null)
    try {
      const savedRows = await saveTestCasesApi(scenarioId, testCases)
      // Merge saved rows back but preserve local-only fields (test_data) not stored in DB
      onTestCasesChange(
        savedRows.map((saved) => ({
          ...saved,
          test_data: testCases.find((tc) =>
            typeof tc.id === 'number' ? tc.id === saved.id : true
          )?.test_data ?? null,
        }))
      )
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
    <div className="border border-blue-200 bg-blue-50/30 rounded-2xl shadow-sm p-6 space-y-4">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold bg-blue-100 text-blue-700 ring-1 ring-blue-300">
              Step 2
            </span>
            <h4 className="text-sm font-semibold text-slate-700">Test Cases</h4>
          </div>
          <p className="mt-0.5 text-xs text-slate-400 max-w-md truncate" title={scenarioTitle}>
            For: <span className="italic">{scenarioTitle}</span>
          </p>
        </div>

        <button
          onClick={handleGenerate}
          disabled={isGenerating || isSaving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          {isGenerating ? (
            <>
              <Spinner />
              Generating…
            </>
          ) : (
            <>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-3.5 w-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2.5"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.347.347a3.002 3.002 0 01-.765 1.897L13 20H11l-.962-1.12a3.002 3.002 0 01-.765-1.897l-.347-.347z"
                />
              </svg>
              Generate Test Cases
            </>
          )}
        </button>
      </div>

      {/* ── Loading state ───────────────────────────────────────────────────── */}
      {isGenerating && (
        <div className="flex items-center gap-3 text-slate-500 py-4 justify-center">
          <Spinner />
          <span className="text-sm">Generating detailed tests…</span>
        </div>
      )}

      {/* ── Test case list ──────────────────────────────────────────────────── */}
      {!isGenerating && testCases.length > 0 && (
        <div className="space-y-4">
          {testCases.map((tc, idx) => {
            const cardStyle = STATUS_STYLES[tc.status] ?? STATUS_STYLES['Not Run']
            const isLoadingThisCard = !!loadingData[tc.id]

            return (
              <div
                key={tc.id}
                className={`rounded-xl border-2 p-4 space-y-3 shadow-sm transition-colors ${cardStyle}`}
              >
                {/* ── Card Header ── */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  {/* Left: index + type badge + status dropdown */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-400">TC {idx + 1}</span>
                    <TypeBadge type={tc.type} />

                    {/* Status dropdown */}
                    <select
                      value={tc.status ?? 'Not Run'}
                      onChange={(e) => handleStatusChange(tc.id, e.target.value)}
                      disabled={isSaving}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-400 transition cursor-pointer disabled:opacity-40 ${
                        STATUS_SELECT_STYLES[tc.status] ?? STATUS_SELECT_STYLES['Not Run']
                      }`}
                    >
                      <option value="Not Run">Not Run</option>
                      <option value="Passed">Passed</option>
                      <option value="Failed">Failed</option>
                      <option value="Blocked">Blocked</option>
                    </select>
                  </div>

                  {/* Right: Generate Data + Draft Bug + Delete buttons */}
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleGenerateData(tc.id)}
                      disabled={isSaving || isLoadingThisCard}
                      title="Generate test data"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-violet-600 hover:bg-violet-50 border border-violet-200 hover:border-violet-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      {isLoadingThisCard ? (
                        <>
                          <Spinner />
                          <span>Generating…</span>
                        </>
                      ) : (
                        <>
                          <DataIcon />
                          <span>Generate Data</span>
                        </>
                      )}
                    </button>

                    {tc.status === 'Failed' && (
                      <button
                        onClick={() => handleDraftBug(tc)}
                        disabled={isSaving || (isDraftingBug && draftingBugTcId === tc.id)}
                        title={typeof tc.id !== 'number' ? '⚠ Save test cases first' : 'Draft a bug report'}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 hover:border-red-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        {isDraftingBug && draftingBugTcId === tc.id ? (
                          <>
                            <Spinner />
                            <span>Drafting…</span>
                          </>
                        ) : (
                          <>
                            <span>🐛</span>
                            <span>
                              Draft Bug Report
                              {typeof tc.id !== 'number' && (
                                <span className="ml-1 text-amber-500 font-bold">⚠</span>
                              )}
                            </span>
                          </>
                        )}
                      </button>
                    )}


                    <button
                      onClick={() => handleDelete(tc.id)}
                      title="Delete test case"
                      disabled={isSaving}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 transition-colors"
                    >
                      <DeleteIcon />
                      <span className="sr-only sm:not-sr-only text-xs">Delete</span>
                    </button>
                  </div>
                </div>

                {/* ── Title ── */}
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Title</label>
                  <input
                    type="text"
                    value={tc.title}
                    onChange={(e) => handleChange(tc.id, 'title', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white transition"
                  />
                </div>

                {/* ── Type selector ── */}
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Type</label>
                  <select
                    value={tc.type}
                    onChange={(e) => handleChange(tc.id, 'type', e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white transition"
                  >
                    <option>Positive</option>
                    <option>Negative</option>
                    <option>Edge</option>
                  </select>
                </div>

                {/* ── Steps ── */}
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Steps</label>
                  <textarea
                    rows={4}
                    value={tc.steps}
                    onChange={(e) => handleChange(tc.id, 'steps', e.target.value)}
                    placeholder={'1. Step one\n2. Step two\n3. Step three'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-600 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white resize-y transition font-mono"
                  />
                </div>

                {/* ── Expected Result ── */}
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Expected Result</label>
                  <textarea
                    rows={3}
                    value={tc.expected_result}
                    onChange={(e) => handleChange(tc.id, 'expected_result', e.target.value)}
                    placeholder="Describe the expected outcome…"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-600 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white resize-y transition"
                  />
                </div>

                {/* ── Actual Result ── */}
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1 flex items-center gap-1.5">
                    Actual Result
                    {tc.status === 'Failed' && (
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold bg-red-100 text-red-600 ring-1 ring-red-300">
                        Failed
                      </span>
                    )}
                    {tc.status === 'Passed' && (
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300">
                        Passed
                      </span>
                    )}
                  </label>
                  <textarea
                    rows={3}
                    value={tc.actual_result ?? ''}
                    onChange={(e) => handleChange(tc.id, 'actual_result', e.target.value)}
                    placeholder="What actually happened when this test was run…"
                    className={`w-full px-3 py-2 rounded-lg border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:border-transparent resize-y transition ${
                      tc.status === 'Failed'
                        ? 'border-red-300 bg-red-50 text-red-700 placeholder-red-300 focus:ring-red-400'
                        : tc.status === 'Passed'
                        ? 'border-green-300 bg-green-50 text-green-700 placeholder-green-300 focus:ring-green-400'
                        : 'border-slate-300 bg-white text-slate-600 focus:ring-blue-500'
                    }`}
                  />
                </div>

                {/* ── Test Data Block ── */}
                {tc.test_data && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1 flex items-center gap-1.5">
                      <DataIcon />
                      Generated Test Data
                    </label>
                    <pre className="bg-gray-800 text-green-400 p-4 rounded-md text-sm overflow-x-auto leading-relaxed">
                      <code>{tc.test_data}</code>
                    </pre>
                  </div>
                )}

                {/* ── Loading skeleton for data ── */}
                {isLoadingThisCard && !tc.test_data && (
                  <div className="bg-gray-800 rounded-md p-4 flex items-center gap-3 text-green-400 text-sm">
                    <Spinner />
                    <span>Generating test data…</span>
                  </div>
                )}
              </div>
            )
          })}

          {/* ── Save bar ──────────────────────────────────────────────────── */}
          <div className="pt-4 border-t border-blue-100 flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <button
                onClick={handleAddManualTestCase}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border-2 border-dashed border-slate-300 text-xs font-semibold text-slate-500 hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50/30 disabled:opacity-40 transition-all"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
                Add Test Case
              </button>

              <div>
                {saveStatus === 'success' && (
                  <div className="flex items-center gap-1.5 text-emerald-600 text-sm font-medium">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                    Test cases saved successfully!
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
                {saveStatus === 'ai-error' && (
                  <div className="flex items-center gap-1.5 text-red-500 text-sm font-medium">
                    ⚠ AI generation failed. Check backend logs.
                  </div>
                )}
                {saveStatus === 'save-scenarios-first' && (
                  <div className="flex items-center gap-1.5 text-amber-600 text-sm font-medium">
                    ⚠ Save the scenarios first before saving test cases.
                  </div>
                )}
                {saveStatus === 'draft-error' && (
                  <div className="flex items-center gap-1.5 text-red-500 text-sm font-medium">
                    ⚠ Save test cases first before drafting a bug report.
                  </div>
                )}
              </div>
            </div>

            <button
              onClick={handleSave}
              disabled={isSaving || testCases.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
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
                  Save Test Cases
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ── Empty prompt ────────────────────────────────────────────────────── */}
      {!isGenerating && testCases.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-4">
          <p className="text-xs text-slate-400 text-center">
            Click "Generate Test Cases" to create detailed tests, or add one manually.
          </p>
          <button
            onClick={handleAddManualTestCase}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border-2 border-dashed border-slate-300 text-xs font-semibold text-slate-500 hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50/30 transition-all"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Add Test Case
          </button>
        </div>
      )}

      {/* ── Bug Review Modal ─────────────────────────────────────────────────── */}
      <BugReviewModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        draftData={currentDraft}
        onPush={handlePushBug}
      />

      {/* ── Toast notification ───────────────────────────────────────────────── */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-white border border-emerald-300 text-emerald-700 text-sm font-semibold px-5 py-3 rounded-xl shadow-lg animate-fade-in"
        >
          {toastMessage}
        </div>
      )}
    </div>
  )
}

