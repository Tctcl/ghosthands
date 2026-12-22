import type { SwitchCapabilities } from "../../../shared/switch.js";
import { AndroidFileCopy } from "./AndroidFileCopy";
import { SwitchFileBrowser } from "./SwitchFileBrowser";

export function FilesSection({
  serial,
  name,
  isSwitch,
  reachable,
  capabilities,
  androidDestination,
  androidDestinationError,
  onChooseAndroidDestination,
  switchFolder,
  onSwitchFolderChosen,
}: {
  readonly serial: string;
  readonly name: string;
  readonly isSwitch: boolean;
  readonly reachable: boolean;
  readonly capabilities: SwitchCapabilities | undefined;
  readonly androidDestination: string | undefined;
  readonly androidDestinationError: string | undefined;
  readonly onChooseAndroidDestination: () => Promise<void>;
  readonly switchFolder: string | undefined;
  readonly onSwitchFolderChosen: (path: string) => void;
}) {
  return (
    <div className="dw-page">
      <header className="dw-page-head">
        <div className="dw-page-copy">
          <h1 className="dw-page-title">Files</h1>
          <p className="dw-page-sub">
            {isSwitch
              ? `Browse the SD card on ${name} over FTP. Copies stay inside the PC folder you pick.`
              : `Folders under /sdcard on ${name}. Copy them to a folder on this PC; Ghosthands never deletes anything on the phone.`}
          </p>
        </div>
      </header>

      <section className="dw-card" aria-label={isSwitch ? "Switch files over FTP" : "Android files"}>
        {isSwitch ? (
          <>
            {capabilities?.probe.ftpd !== true && (
              <p className="dw-note">
                ftpd did not answer on port 5000. Start ftpd on the Switch to browse files and back up saves.
              </p>
            )}
            <SwitchFileBrowser ip={serial} folder={switchFolder} onFolderChosen={onSwitchFolderChosen} />
          </>
        ) : (
          <AndroidFileCopy
            serial={serial}
            reachable={reachable}
            destination={androidDestination}
            destinationError={androidDestinationError}
            onChooseDestination={onChooseAndroidDestination}
            intro="Pick folders under /sdcard, choose a folder on this PC, then copy. Progress and results appear below."
          />
        )}
      </section>
    </div>
  );
}
