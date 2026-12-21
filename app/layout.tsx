import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Sidebar } from "./components/sidebar";
import { ProgressPanel } from "./components/progress-panel";

// Apple devices use the system font (SF Pro); everyone else gets Inter, the closest open match.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Assessment writer",
  description:
    "Upload an assessment, add your students, choose an English level and regional voice, and get a completed copy for each student.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full md:flex">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        <ProgressPanel />
      </body>
    </html>
  );
}
