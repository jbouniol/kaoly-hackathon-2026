'use client';
import { X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from './button';

export function Dialog({
  trigger,
  title,
  description,
  children,
  locked = false,
  ...props
}: ComponentProps<typeof Primitive.Root> & {
  trigger: ReactNode;
  title: string;
  description: string;
  locked?: boolean;
}) {
  return (
    <Primitive.Root {...props}>
      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Overlay className="bs-overlay">
          <Primitive.Content
            className="bs-dialog"
            onEscapeKeyDown={(event) => {
              if (locked) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (locked) event.preventDefault();
            }}
          >
            <div className="bs-dialog-top">
              <Primitive.Title>{title}</Primitive.Title>
              <Primitive.Close asChild>
                <Button type="button" variant="plain" aria-label="Fermer" disabled={locked}>
                  <X size={22} aria-hidden />
                </Button>
              </Primitive.Close>
            </div>
            <Primitive.Description className="mb-4 text-muted">{description}</Primitive.Description>
            {children}
          </Primitive.Content>
        </Primitive.Overlay>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
