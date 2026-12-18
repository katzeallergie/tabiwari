import type { InputHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-12 w-full min-w-0 rounded-[10px] border border-line bg-surface px-3 text-base text-ink placeholder:text-muted/70 focus:border-rail focus:outline-none focus:ring-2 focus:ring-rail/20 disabled:bg-subtle',
        className,
      )}
      {...props}
    />
  )
}

export function Label({ children, className, htmlFor }: { children: React.ReactNode; className?: string; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn('mb-1.5 block text-[13px] font-semibold text-muted', className)}>
      {children}
    </label>
  )
}
