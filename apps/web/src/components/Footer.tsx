import React from "react";
import Link from "next/link";
import { API_ORIGIN } from "@/lib/api";

export function Footer() {
  return (
    <footer
      className="mt-16 border-t py-10 no-print"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div>
          <p className="font-editorial text-lg font-semibold">EduSphere — Orion LMS</p>
          <p className="mt-1 max-w-md text-sm" style={{ color: "var(--text-secondary)" }}>
            Structured course authoring, sequential mastery enforcement, deterministic assessment
            grading, and verifiable academic credentials.
          </p>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm" style={{ color: "var(--text-secondary)" }}>
          <Link href="/courses" className="hover:underline">
            Course Catalog
          </Link>
          <Link href="/verify" className="hover:underline">
            Certificate Verification
          </Link>
          <Link href="/dashboard" className="hover:underline">
            Workspace
          </Link>
          <a
            href={`${API_ORIGIN}/api-docs`}
            target="_blank"
            rel="noreferrer"
            className="hover:underline"
          >
            OpenAPI Docs
          </a>
        </div>
      </div>
    </footer>
  );
}
