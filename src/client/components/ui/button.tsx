import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl text-base font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
  {
    variants: {
      variant: {
        default: 'bg-brand-600 text-white shadow-sm active:bg-brand-700',
        secondary: 'bg-slate-100 text-slate-900 active:bg-slate-200',
        outline: 'border border-slate-300 bg-white text-slate-900 active:bg-slate-50',
        destructive: 'bg-rose-600 text-white active:bg-rose-700',
        ghost: 'text-brand-700 active:bg-brand-50',
      },
      size: {
        default: 'h-12 px-5',
        sm: 'h-10 px-3 text-sm',
        lg: 'h-14 px-6 text-lg',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ className, variant, size, asChild, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
