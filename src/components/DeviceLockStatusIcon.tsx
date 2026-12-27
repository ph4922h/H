import type { DeviceLockStatusKind } from '../lib/connectionState';

interface DeviceLockStatusIconProps {
  kind: DeviceLockStatusKind;
  label?: string;
  size?: 'sm' | 'lg';
  className?: string;
}

export function DeviceLockStatusIcon({
  kind,
  label,
  size = 'sm',
  className = '',
}: DeviceLockStatusIconProps) {
  const isKnown = kind === 'locked' || kind === 'unlocked';
  const sizeClasses = size === 'lg' ? 'w-14 h-14' : 'w-4 h-4';

  return (
    <svg
      viewBox="0 0 24 24"
      className={`${sizeClasses} shrink-0 ${
        isKnown ? 'text-[var(--color-accent)]' : 'text-[#7C879C]'
      } ${className}`.trim()}
      fill="none"
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      <rect
        x="5"
        y="2"
        width="14"
        height="20"
        rx="2.5"
        stroke="currentColor"
        strokeWidth={size === 'lg' ? '1.75' : '2'}
      />
      {kind === 'unlocked' ? (
        <>
          {size === 'lg' ? (
            <circle
              cx="12"
              cy="16.5"
              r="2.8"
              stroke="currentColor"
              strokeWidth="1.15"
              strokeOpacity="0.4"
            />
          ) : null}
          <circle cx="12" cy="16.5" r="1.35" fill="currentColor" />
        </>
      ) : kind === 'locked' ? (
        <>
          <path
            d="M10 11.2V9.5a2 2 0 0 1 4 0v1.7"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <rect
            x="8.8"
            y="11.2"
            width="6.4"
            height="4.8"
            rx="1"
            stroke="currentColor"
            strokeWidth="1.65"
          />
        </>
      ) : (
        <>
          <path
            d="M9.75 9.2a2.25 2.25 0 0 1 4.45.45c0 1.35-2.2 1.85-2.2 3.25"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle cx="12" cy="16.5" r="1.35" fill="currentColor" />
        </>
      )}
    </svg>
  );
}
