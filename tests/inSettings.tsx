import type { ReactNode } from "react";
import { SettingsShell, type SettingsPage, type SettingsPlace, type SettingsSection } from "../src/components/settings/SettingsShell";

interface InSettingsProps {
  section: SettingsSection;
  page?: SettingsPage;
  onClose?: () => void;
  onNavigate?: (place: SettingsPlace) => void;
  closeSignal?: number;
  children: ReactNode;
}

/** One section of Settings on its own, in the panel it always stands in. */
export function InSettings({ section, page, onClose = () => undefined, onNavigate = () => undefined, closeSignal, children }: InSettingsProps) {
  return (
    <SettingsShell place={{ section, page }} onNavigate={onNavigate} onClose={onClose} closeSignal={closeSignal}>
      {(shown) => (shown === section ? children : null)}
    </SettingsShell>
  );
}
