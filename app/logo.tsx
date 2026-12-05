/** The app's mark (same drawing as app/icon.svg): a locked document on a blue tile. */
export function Logo({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <rect width="64" height="64" rx="14" fill="#2563eb" />
      <path d="M23 13.5a3 3 0 0 1 3-3h13.5l9.5 9.5v22.5a3 3 0 0 1-3 3H26a3 3 0 0 1-3-3z" fill="#fff" opacity=".42" />
      <path d="M15 21.5a3 3 0 0 1 3-3h13.5l9.5 9.5v24.5a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3z" fill="#fff" />
      <path d="M31.5 18.5V25a3 3 0 0 0 3 3H41z" fill="#bfdbfe" />
      <circle cx="28" cy="38" r="3.6" fill="#2563eb" />
      <path d="M26.4 40h3.2l1.1 7.2h-5.4z" fill="#2563eb" />
    </svg>
  );
}
