import { useState } from 'react'
import './App.css'
import AppHeader from './Components/AppHeader'
import ResumeReviewer from './Pages/ResumeReviewer'

function App() {
  // Changing the key remounts the reviewer, which clears the form and results.
  const [reviewKey, setReviewKey] = useState(0)
  const [showingResults, setShowingResults] = useState(false)

  const startNewReview = () => {
    setReviewKey((key) => key + 1)
    setShowingResults(false)
    window.scrollTo({ top: 0 })
  }

  return (
    <>
      <AppHeader onNewReview={showingResults ? startNewReview : undefined} />
      <div className="App">
        <main>
          <ResumeReviewer key={reviewKey} onResultsChange={setShowingResults} />
        </main>
      </div>
    </>
  )
}

export default App
