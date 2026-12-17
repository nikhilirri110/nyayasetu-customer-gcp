import { useEffect } from 'react'
import { useCase } from '@/components/case-context'

export function useCaseRestoration() {
  const { forceCaseRestoration } = useCase()

  // Ensure case restoration only once when hook is used
  useEffect(() => {
    console.log('useCaseRestoration: Ensuring case restoration')
    
    // Single restoration call
    forceCaseRestoration()
  }, []) // Remove forceCaseRestoration dependency to prevent loops

  return { forceCaseRestoration }
}
