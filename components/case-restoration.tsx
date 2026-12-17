"use client"

import { useEffect } from 'react'
import { useCase } from './case-context'

export function CaseRestoration() {
  const { forceCaseRestoration } = useCase()

  // Check for case restoration only once when component mounts
  useEffect(() => {
    console.log('CaseRestoration: Ensuring case restoration on page load')
    
    // Single restoration call
    forceCaseRestoration()
  }, [forceCaseRestoration])

  return null // This component doesn't render anything
}
