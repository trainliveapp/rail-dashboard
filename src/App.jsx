import { lazy, Suspense, useState, useEffect } from 'react'
import { Routes, Route } from 'react-router-dom'
import SplashScreen from './components/SplashScreen'
import useVisibleViewport from './lib/useVisibleViewport'

const HomeDashboard = lazy(() => import('./pages/HomeDashboard'))
const SignInPage = lazy(() => import('./pages/SignInPage'))
const SignupPage = lazy(() => import('./pages/SignupPage'))
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'))
const CheckEmailPage = lazy(() => import('./pages/CheckEmailPage'))
const CreatePasswordPage = lazy(() => import('./pages/CreatePasswordPage'))
const AlertsPage = lazy(() => import('./pages/AlertsPage'))

export default function App() {
  useVisibleViewport()
  const [showSplash, setShowSplash] = useState(true)
  const [fadingOut, setFadingOut] = useState(false)

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFadingOut(true), 2000)
    const removeTimer = setTimeout(() => setShowSplash(false), 2500)
    return () => {
      clearTimeout(fadeTimer)
      clearTimeout(removeTimer)
    }
  }, [])

  if (showSplash) return <SplashScreen fadingOut={fadingOut} />

  return (
    <Suspense fallback={<SplashScreen fadingOut={false} />}>
      <Routes>
        <Route path="/" element={<HomeDashboard />} />
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/check-email" element={<CheckEmailPage />} />
        <Route path="/reset-password" element={<CreatePasswordPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
      </Routes>
    </Suspense>
  )
}
