import { cn } from '@/lib/utils';
import { CouncilGPTLogo, CouncilGPTMark } from '@/components/brand';

/** CouncilGPT monogram (brand pack C/G mark). */
export function Monogram({ className }: { className?: string }) {
  return <CouncilGPTMark className={cn('size-6', className)} />;
}

/** The same lockup the product uses: C/G mark with the serif wordmark. Follows text colour. */
export function Wordmark({ className }: { className?: string }) {
  return <CouncilGPTLogo serif className={cn('text-[21px] text-current', className)} markClassName="size-[1.2em]" />;
}
