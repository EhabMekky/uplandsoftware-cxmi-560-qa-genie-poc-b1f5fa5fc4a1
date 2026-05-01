import JiraScenarioDashboard from './components/JiraScenarioDashboard'

export default function App() {
  return (
    <div className="min-h-screen bg-slate-100 py-10 px-6">
      <header className="max-w-[1600px] mx-auto mb-8">
        <div className="flex items-center justify-center gap-4">
          <img
            src="/logo.png"
            alt="QA Genie logo"
            className="w-32 h-32 object-contain drop-shadow-sm"
          />
          <div>
            <h1 className="text-2xl font-bold text-slate-800 leading-none">QA Genie</h1>
            <p className="text-xs text-slate-400 mt-0.5">AI-Powered QA Automation Platform</p>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto w-full">
        <JiraScenarioDashboard />
      </main>
    </div>
  )
}

