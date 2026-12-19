'use client';

import { ChevronDown } from 'lucide-react';
import {
  Collapsible as CollapsiblePrimitive,
  Slider as SliderPrimitive,
  Switch as SwitchPrimitive,
} from 'radix-ui';
import styles from './controls.module.css';

export function Slider(props: {
  id?: string;
  ariaLabel: string;
  value: number;
  min?: number;
  max: number;
  step?: number;
  onValueChange: (value: number) => void;
  disabled?: boolean;
}): React.JSX.Element {
  const { id, ariaLabel, value, min = 0, max, step = 1, onValueChange, disabled } = props;
  return (
    <SliderPrimitive.Root
      className={styles.sliderRoot}
      value={[value]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(values) => {
        if (typeof values[0] === 'number') onValueChange(values[0]);
      }}
    >
      <SliderPrimitive.Track className={styles.sliderTrack}>
        <SliderPrimitive.Range className={styles.sliderRange} />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb id={id} aria-label={ariaLabel} className={styles.sliderThumb} />
    </SliderPrimitive.Root>
  );
}

export function Switch(props: {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}): React.JSX.Element {
  const { id, checked, onCheckedChange, ariaLabel, disabled } = props;
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={ariaLabel}
      disabled={disabled}
      className={styles.switchRoot}
    >
      <SwitchPrimitive.Thumb className={styles.switchThumb} />
    </SwitchPrimitive.Root>
  );
}

export function Disclosure(props: {
  summary: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
}): React.JSX.Element {
  const { summary, children, defaultOpen = false, className } = props;
  return (
    <CollapsiblePrimitive.Root
      defaultOpen={defaultOpen}
      className={className ? `${styles.disclosure} ${className}` : styles.disclosure}
    >
      <CollapsiblePrimitive.Trigger className={styles.disclosureTrigger}>
        <span>{summary}</span>
        <ChevronDown size={18} aria-hidden className={styles.disclosureChevron} />
      </CollapsiblePrimitive.Trigger>
      <CollapsiblePrimitive.Content className={styles.disclosureContent}>
        {children}
      </CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  );
}
