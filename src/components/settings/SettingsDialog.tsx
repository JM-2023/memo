import { AccessPane, type AccessPaneProps } from "./AccessPane";
import { GeneralPane, type GeneralPaneProps } from "./GeneralPane";
import { ReviewPane, type ReviewPaneProps } from "./ReviewPane";
import { SecurityPane, type SecurityPaneProps } from "./SecurityPane";
import { SemanticPane, type SemanticPaneProps } from "./SemanticPane";
import { SettingsShell, type SettingsPlace, type SettingsSection } from "./SettingsShell";
import { StoragePane, type StoragePaneProps } from "./StoragePane";

interface SettingsDialogProps {
  place: SettingsPlace;
  onNavigate: (place: SettingsPlace) => void;
  onClose: () => void;
  closeSignal?: number;
  general: GeneralPaneProps;
  review: ReviewPaneProps;
  semantic: SemanticPaneProps;
  security: Omit<SecurityPaneProps, "page" | "onPage">;
  access: AccessPaneProps;
  storage: StoragePaneProps;
}

/** Everything there is to set, in one panel: which section shows what. */
export function SettingsDialog({ place, onNavigate, onClose, closeSignal, general, review, semantic, security, access, storage }: SettingsDialogProps) {
  function pane(section: SettingsSection) {
    switch (section) {
      case "general":
        return <GeneralPane {...general} />;
      case "review":
        return <ReviewPane {...review} />;
      case "semantic":
        return <SemanticPane {...semantic} />;
      case "security":
        return <SecurityPane {...security} page={place.section === "security" ? place.page : undefined} onPage={(page) => onNavigate({ section: "security", page })} />;
      case "access":
        return <AccessPane {...access} />;
      case "storage":
        return <StoragePane {...storage} />;
    }
  }
  return (
    <SettingsShell place={place} onNavigate={onNavigate} onClose={onClose} closeSignal={closeSignal}>
      {pane}
    </SettingsShell>
  );
}
