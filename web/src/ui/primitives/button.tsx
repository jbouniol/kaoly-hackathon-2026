import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';

const buttonVariants = cva('bs-button', {
  variants: { variant: { primary: 'bs-primary', secondary: 'bs-secondary', plain: 'bs-plain' } },
  defaultVariants: { variant: 'primary' },
});

export function Button({
  asChild,
  variant,
  className,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot.Root : 'button';
  return (
    <Component data-slot="button" className={buttonVariants({ variant, className })} {...props} />
  );
}
