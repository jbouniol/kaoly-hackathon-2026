'use client';

import { Check, ChevronDown } from 'lucide-react';
import { Select as Primitive } from 'radix-ui';
import styles from './select.module.css';

const EMPTY_VALUE = '__empty__';

export type SelectOption = { value: string; label: string };

export function Select(props: {
  id?: string;
  ariaLabel: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}): React.JSX.Element {
  const { id, ariaLabel, value, onValueChange, options, placeholder, className, disabled } = props;
  const hasEmptyOption = options.some((option) => option.value === '');
  const mappedValue = value === '' ? (hasEmptyOption ? EMPTY_VALUE : '') : value;

  return (
    <Primitive.Root
      value={mappedValue}
      onValueChange={(next) => onValueChange(next === EMPTY_VALUE ? '' : next)}
      disabled={disabled}
    >
      <Primitive.Trigger
        id={id}
        aria-label={ariaLabel}
        className={className ? `${styles.trigger} ${className}` : styles.trigger}
      >
        <Primitive.Value placeholder={placeholder} />
        <Primitive.Icon className={styles.icon}>
          <ChevronDown size={16} aria-hidden />
        </Primitive.Icon>
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content className={styles.content} position="popper" sideOffset={4}>
          <Primitive.Viewport className={styles.viewport}>
            {options.map((option) => {
              const itemValue = option.value === '' ? EMPTY_VALUE : option.value;
              return (
                <Primitive.Item key={itemValue} value={itemValue} className={styles.item}>
                  <Primitive.ItemText>{option.label}</Primitive.ItemText>
                  <Primitive.ItemIndicator className={styles.indicator}>
                    <Check size={15} aria-hidden />
                  </Primitive.ItemIndicator>
                </Primitive.Item>
              );
            })}
          </Primitive.Viewport>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
