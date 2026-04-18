import * as React from 'react';

import { cn } from '@/lib/utils';

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  /** 0..1 */
  value: number;
  /** Show a subtle striped animation when the bar is still moving. */
  indeterminate?: boolean;
}

export function Progress({
  value,
  indeterminate,
  className,
  ...rest
}: ProgressProps) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn(
        'relative h-2 w-full overflow-hidden rounded-full bg-secondary',
        className,
      )}
      {...rest}
    >
      <div
        className={cn(
          'h-full bg-primary transition-[width] duration-500 ease-out',
          indeterminate &&
            'animate-[progress-stripes_1.2s_linear_infinite] bg-[linear-gradient(45deg,theme(colors.primary.DEFAULT)_25%,theme(colors.primary.DEFAULT/0.7)_25%,theme(colors.primary.DEFAULT/0.7)_50%,theme(colors.primary.DEFAULT)_50%,theme(colors.primary.DEFAULT)_75%,theme(colors.primary.DEFAULT/0.7)_75%)] bg-[length:1rem_1rem]',
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
