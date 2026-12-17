"use client"

import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Briefcase } from "lucide-react"

interface NoCaseSelectedProps {
  title?: string
  description?: string
  icon?: React.ReactNode
}

export function NoCaseSelected({ 
  title = "No Case Selected",
  description = "Please select a case to get started.",
  icon
}: NoCaseSelectedProps) {
  const router = useRouter()

  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <div className="mb-4 text-muted-foreground">
        {icon ? icon : <Briefcase className="h-12 w-12" />}
      </div>
      <h3 className="text-lg font-medium text-muted-foreground mb-2">
        {title}
      </h3>
      <p className="text-sm text-muted-foreground max-w-md mb-4">
        {description}
      </p>
      <Button 
        variant="default"
        onClick={() => router.push('/dashboard')}
      >
        Go to Cases
      </Button>
    </div>
  )
}

