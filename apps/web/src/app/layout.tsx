import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "EduSphere | Orion LMS — Course Authoring, Learning & Assessment Platform",
  description:
    "Enterprise learning management system with sequential course delivery, deterministic MCQ & rubric grading, FastAPI cohort analytics, and verifiable certificates.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col">
        <Providers>
          <Navbar />
          <main className="flex-1 min-w-0 w-full">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
