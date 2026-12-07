"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Clock, Layers, Search, Users } from "lucide-react";
import { CategoryArtwork } from "@/components/CategoryArtwork";
import { Reveal } from "@/components/Motion";
import { apiFetch, formatMoney } from "@/lib/api";

interface CourseItem {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  estimatedHours: number;
  priceCents: number;
  currency: string;
  instructorName: string;
  lessonCount: number;
  enrolledCount: number;
  sequentialUnlock: boolean;
}

export default function CoursesCatalogPage() {
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState("");
  const [category, setCategory] = useState("");

  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  if (level) params.set("level", level);
  if (category) params.set("category", category);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["catalog", search, level, category],
    queryFn: () =>
      apiFetch<{ items: CourseItem[]; pagination: { total: number } }>(
        `/courses?${params.toString()}`
      ),
  });

  const courses = data?.items || [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div
        className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between animate-fade-up"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--accent-primary)" }}>
            Course Catalog
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-semibold sm:text-4xl">
            Structured Technical Curriculum
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            Filter by engineering domain or proficiency level. Prerequisites and sequential mastery are enforced on the server.
          </p>
        </div>
        <span className="font-code text-xs font-semibold rounded-full px-3 py-1 surface-subtle self-start">
          {data?.pagination.total ?? 0} course(s) available
        </span>
      </div>

      {/* Responsive Filter Bar */}
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-12">
        <div className="relative sm:col-span-6">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "var(--text-muted)" }} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search courses by title, topic, or keyword..."
            aria-label="Search courses"
            className="w-full rounded-xl border py-2.5 pl-10 pr-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter by category"
            className="w-full rounded-xl border px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
          >
            <option value="">All Categories</option>
            <option value="Backend & Data">Backend & Data</option>
            <option value="Python & Analytics">Python & Analytics</option>
            <option value="Security & DevOps">Security & DevOps</option>
            <option value="Frontend Engineering">Frontend Engineering</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            aria-label="Filter by difficulty level"
            className="w-full rounded-xl border px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
          >
            <option value="">All Levels</option>
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
        </div>
      </div>

      {isLoading ? (
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="surface-card h-72 animate-pulse rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <div className="surface-card mt-8 rounded-xl p-6 text-sm" style={{ color: "var(--danger)" }}>
          Failed to load courses. Confirm the Express API is reachable.
        </div>
      ) : courses.length === 0 ? (
        <div className="surface-card mt-8 rounded-xl p-8 text-center">
          <p className="font-medium">No courses match your filters.</p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setCategory("");
              setLevel("");
            }}
            className="btn-outline mt-3 rounded-lg px-4 py-2 text-xs font-medium"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course, idx) => (
            <Reveal key={course.id} delayMs={idx * 65}>
              <Link
                href={`/courses/${course.slug}`}
                className="surface-card surface-card-interactive group flex h-full flex-col justify-between rounded-xl overflow-hidden"
              >
                <div>
                  <CategoryArtwork category={course.category} level={course.level} />
                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium" style={{ color: "var(--text-muted)" }}>
                        {course.category}
                      </span>
                      <span
                        className="rounded-full px-2.5 py-0.5 font-code text-xs font-semibold"
                        style={{
                          backgroundColor:
                            course.priceCents > 0
                              ? "var(--accent-amber-soft)"
                              : "var(--accent-primary-soft)",
                          color:
                            course.priceCents > 0
                              ? "var(--accent-amber)"
                              : "var(--accent-primary)",
                        }}
                      >
                        {formatMoney(course.priceCents, course.currency)}
                      </span>
                    </div>

                    <h2 className="mt-2.5 text-lg font-semibold leading-snug group-hover:underline">
                      {course.title}
                    </h2>
                    <p className="mt-2 line-clamp-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                      {course.subtitle}
                    </p>
                    <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
                      Instructor: <span className="font-medium">{course.instructorName}</span>
                    </p>
                  </div>
                </div>

                <div
                  className="mx-5 mb-5 flex flex-wrap items-center justify-between gap-2 border-t pt-3.5 text-xs"
                  style={{ borderColor: "var(--border-hairline)", color: "var(--text-muted)" }}
                >
                  <span className="inline-flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5" />
                    {course.lessonCount} lessons
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {course.estimatedHours}h
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {course.enrolledCount}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 font-semibold transition-transform group-hover:translate-x-0.5"
                    style={{ color: "var(--accent-primary)" }}
                  >
                    Open <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      )}
    </div>
  );
}
