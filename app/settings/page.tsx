import type { Metadata } from "next";
import { SettingsManager } from "../components/settings-manager";

export const metadata: Metadata = { title: "Settings · Assessment writer" };

export default function SettingsPage() {
  return <SettingsManager />;
}
