"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, LogOut, Menu, Moon, ShieldCheck, Sun, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { PaletteName, useTheme } from "@/context/ThemeContext";

const ROLE_LABELS: Record<string, string> = {
  learner: "Learner",
  instructor: "Instructor",
  course_author: "Course Author",
  assessor: "Assessor",
  admin: "Administrator",
};

const PALETTE_SWATCHES: Array<{ id: PaletteName; label: string; color: string }> = [
  { id: "cobalt", label: "Cobalt Ink", color: "#1e3a8a" },
  { id: "burgundy", label: "Burgundy Press", color: "#7f1d1d" },
  { id: "botanical", label: "Botanical", color: "#0f5132" },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { theme, palette, toggleTheme, setPalette } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { href: "/", label: "Home" },
    { href: "/courses", label: "Catalog" },
    { href: "/verify", label: "Verify Certificate" },
    ...(user ? [{ href: "/dashboard", label: "Workspace" }] : []),
  ];

  const handleLogout = async () => {
    await logout();
    setMobileOpen(false);
    router.push("/");
  };

  return (
    <header
      className="sticky top-0 z-40 border-b backdrop-blur-md no-print"
      style={{
        backgroundColor: "color-mix(in srgb, var(--bg-surface) 92%, transparent)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-md"
        >
          <span
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white font-semibold"
            style={{ backgroundColor: "var(--accent-primary)" }}
          >
            <BookOpen className="h-4.5 w-4.5" />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="font-editorial text-lg font-semibold tracking-tight">EduSphere</span>
            <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Orion LMS
            </span>
          </span>
        </Link>

        <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
          {navLinks.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: active ? "var(--accent-primary-soft)" : "transparent",
                  color: active ? "var(--accent-primary)" : "var(--text-secondary)",
                }}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          {/* Curated Palette Switcher */}
          <div
            className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5"
            style={{ borderColor: "var(--border-hairline)", backgroundColor: "var(--bg-subtle)" }}
            role="group"
            aria-label="Accent color theme"
          >
            {PALETTE_SWATCHES.map((sw) => (
              <button
                key={sw.id}
                type="button"
                onClick={() => setPalette(sw.id)}
                title={`${sw.label} theme`}
                aria-label={`${sw.label} theme`}
                className="h-4 w-4 rounded-full transition-transform hover:scale-110"
                style={{
                  backgroundColor: sw.color,
                  outline: palette === sw.id ? "2px solid var(--text-primary)" : "none",
                  outlineOffset: "2px",
                }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
            className="btn-outline flex h-9 w-9 items-center justify-center rounded-lg"
            title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
          >
            {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>

          {user ? (
            <div className="flex items-center gap-2.5">
              <Link
                href="/dashboard"
                className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm"
                style={{
                  borderColor: "var(--border-hairline)",
                  backgroundColor: "var(--bg-subtle)",
                }}
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold text-white"
                  style={{ backgroundColor: "var(--accent-primary)" }}
                >
                  {user.initials}
                </span>
                <span className="font-medium max-w-[140px] truncate">{user.fullName}</span>
                <span
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: "var(--accent-primary-soft)",
                    color: "var(--accent-primary)",
                  }}
                >
                  {ROLE_LABELS[user.role] || user.role}
                </span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="btn-outline flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <>
              <Link
                href="/login"
                className="btn-outline rounded-lg px-3.5 py-2 text-sm font-medium"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="btn-primary rounded-lg px-4 py-2 text-sm font-medium"
              >
                Enroll / Register
              </Link>
            </>
          )}
        </div>

        <div className="flex lg:hidden items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="btn-outline flex h-10 w-10 items-center justify-center rounded-lg"
          >
            {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            className="btn-outline flex h-10 w-10 items-center justify-center rounded-lg"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div
          className="border-t px-4 py-4 lg:hidden max-h-[calc(100dvh-4rem)] overflow-y-auto"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <div className="flex flex-col gap-1.5">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium"
                style={{
                  backgroundColor: pathname === item.href ? "var(--accent-primary-soft)" : "transparent",
                  color: pathname === item.href ? "var(--accent-primary)" : "var(--text-primary)",
                }}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between rounded-lg px-3 py-2 surface-subtle">
            <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              Accent Theme
            </span>
            <div className="flex items-center gap-2">
              {PALETTE_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => setPalette(sw.id)}
                  aria-label={`${sw.label} theme`}
                  className="h-5 w-5 rounded-full"
                  style={{
                    backgroundColor: sw.color,
                    outline: palette === sw.id ? "2px solid var(--text-primary)" : "none",
                    outlineOffset: "2px",
                  }}
                />
              ))}
            </div>
          </div>

          <div className="mt-4 border-t pt-4" style={{ borderColor: "var(--border-hairline)" }}>
            {user ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-1 text-sm">
                  <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
                  <span className="font-medium">{user.fullName}</span>
                  <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                    ({ROLE_LABELS[user.role] || user.role})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="btn-outline flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="btn-outline flex items-center justify-center rounded-lg py-2.5 text-sm font-medium"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileOpen(false)}
                  className="btn-primary flex items-center justify-center rounded-lg py-2.5 text-sm font-medium"
                >
                  Register
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
