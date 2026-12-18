export function ZeckoutMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <rect x="1" y="1" width="30" height="30" rx="5" fill="#181A1E" stroke="#E0A21B" strokeWidth="1.5" />
      <path
        d="M8.5 10.5H23.5L11.5 21.5H23.5"
        stroke="#E0A21B"
        strokeWidth="2.4"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <path d="M16 6.5V9.5M16 22.5V25.5" stroke="#E0A21B" strokeWidth="1.8" strokeLinecap="square" />
    </svg>
  );
}

export function ShieldCheckIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 2L17 5V9.8C17 14.1 14 17.4 10 18.5C6 17.4 3 14.1 3 9.8V5L10 2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M6.8 10.2L9 12.4L13.5 7.9"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LockAlertIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="4" y="9" width="12" height="9" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7 9V6.5C7 4.84 8.34 3.5 10 3.5C11.66 3.5 13 4.84 13 6.5V9" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="10" cy="13.5" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function CopyIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5" y="5" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M3 11H2.5C1.95 11 1.5 10.55 1.5 10V2.5C1.5 1.95 1.95 1.5 2.5 1.5H10C10.55 1.5 11 1.95 11 2.5V3" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function BoltIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M9.2 1.5L3 9H8L6.8 14.5L13 7H8L9.2 1.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PowerOffIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 2V7.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M4.6 4.2C3.3 5.2 2.5 6.8 2.5 8.5C2.5 11.54 4.96 14 8 14C11.04 14 13.5 11.54 13.5 8.5C13.5 6.8 12.7 5.2 11.4 4.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
