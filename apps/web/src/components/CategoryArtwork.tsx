import React from "react";

const CATEGORY_THEMES: Record<
  string,
  { bg: string; stripe: string; badge: string; code: string }
> = {
  "Backend & Data": {
    bg: "#1e3a8a",
    stripe: "rgba(255,255,255,0.14)",
    badge: "SYS-01",
    code: "BEGIN ... FOR UPDATE",
  },
  "Python & Analytics": {
    bg: "#c2410c",
    stripe: "rgba(255,255,255,0.16)",
    badge: "PY-02",
    code: "FastAPI · Pydantic v2",
  },
  "Security & DevOps": {
    bg: "#0f172a",
    stripe: "rgba(96,165,250,0.22)",
    badge: "SEC-03",
    code: "HMAC-SHA256 · RBAC",
  },
  "Frontend Engineering": {
    bg: "#0369a1",
    stripe: "rgba(255,255,255,0.16)",
    badge: "UI-04",
    code: "App Router · WCAG",
  },
};

export function CategoryArtwork({
  category,
  level,
}: {
  category: string;
  level: string;
}) {
  const palette = CATEGORY_THEMES[category] || {
    bg: "#1e3a8a",
    stripe: "rgba(255,255,255,0.14)",
    badge: "EDU",
    code: "Orion LMS",
  };

  return (
    <div
      className="relative h-24 overflow-hidden rounded-t-xl px-4 py-3 text-white flex flex-col justify-between"
      style={{ backgroundColor: palette.bg }}
    >
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-full w-44 opacity-85"
        viewBox="0 0 180 96"
        fill="none"
      >
        <circle cx="145" cy="24" r="52" stroke={palette.stripe} strokeWidth="1.5" />
        <circle cx="145" cy="24" r="34" stroke={palette.stripe} strokeWidth="1.5" />
        <path d="M88 96 L180 4" stroke={palette.stripe} strokeWidth="1.5" />
        <path d="M116 96 L180 32" stroke={palette.stripe} strokeWidth="1.5" />
      </svg>

      <div className="relative flex items-center justify-between text-[11px] font-code">
        <span className="rounded bg-white/15 px-2 py-0.5 font-semibold tracking-wider backdrop-blur-xs">
          {palette.badge}
        </span>
        <span className="rounded bg-black/25 px-2 py-0.5 text-white/95">{level}</span>
      </div>

      <p className="relative font-code text-xs text-white/90 truncate">{palette.code}</p>
    </div>
  );
}
