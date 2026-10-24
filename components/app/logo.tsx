export function Logo() {
  return (
    <span className="flex select-none items-center gap-2">
      <svg viewBox="0 0 512 512" className="size-7" aria-hidden>
        <rect width="512" height="512" rx="116" fill="#3E54C8" />
        <g stroke="#FBF8F1" strokeWidth="38" strokeLinecap="round">
          <path d="M132 176h88M176 132v88" />
          <path d="M292 176h88" />
          <path d="M144 304l64 64M208 304l-64 64" />
        </g>
        <rect x="262" y="282" width="148" height="108" rx="18" fill="#F6DD5E" transform="rotate(-4 336 336)" />
        <g stroke="#26306B" strokeWidth="30" strokeLinecap="round">
          <path d="M298 316h76M298 356h76" />
        </g>
      </svg>
      <span className="font-display text-[19px] font-semibold tracking-tight">MathPad</span>
    </span>
  )
}
