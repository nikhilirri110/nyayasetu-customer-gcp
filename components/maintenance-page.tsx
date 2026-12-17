'use client'

import React from 'react'
import Image from 'next/image'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Loader2 } from 'lucide-react'
import { ShimmeringText } from './ui/shadcn-io/shimmering-text'

export function MaintenancePage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-4">
          <div className="flex justify-center">
            <Image
              src="/logo.svg"
              alt="LISA"
              width={64}
              height={64}
              className="text-primary"
              style={{ filter: 'brightness(0) saturate(100%) invert(100%)' }}
            />
          </div>
          <ShimmeringText text="Under Maintenance" className="text-4xl font-bold" />
          <CardDescription className="text-lg">
            We're currently performing maintenance on the system.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2 text-muted-foreground justify-center">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
          <div className="pt-4 border-t">
            <p className="text-sm text-center">
              We'll be back online as soon as possible.
            </p>
            <p className="text-xs text-muted-foreground text-center">
              Thank you for your patience.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
