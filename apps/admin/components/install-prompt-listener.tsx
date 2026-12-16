'use client'

import { useEffect } from 'react'
import { listenForInstallPrompt } from '@/lib/install-app'

/**
 * On every page, the login included: holds the browser's own invitation so the app is only
 * offered inside the panel, and notes an install made from the browser menu (first steps).
 */
export function InstallPromptListener() {
  useEffect(() => listenForInstallPrompt(), [])
  return null
}
