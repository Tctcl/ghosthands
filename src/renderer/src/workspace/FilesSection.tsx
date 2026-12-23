import type { SwitchCapabilities } from "../../../shared/switch.js";
import { FileBrowser } from "./FileBrowser";
import { SwitchFileBrowser } from "./SwitchFileBrowser";

export function FilesSection({
  serial,
  name,
  isSwitch,
  reachable,
  capabilities,
  switchFolder,
  onSwitchFolderChosen,
}: {
  readonly serial: string;
  readonly name: string;
  readonly isSwitch: boolean;
  readonly reachable: boolean;
  readonly capabilities: SwitchCapabilities | undefined;
  readonly switchFolder: string | undefined;
  readonly onSwitchFolderChosen: (path: string) => void;
}) {
  if (isSwitch) {
    return (
      <div className="dw-page">
        <header className="dw-page-head">
          <div className="dw-page-copy">
            <h1 className="dw-page-title">Files</h1>
            <p className="dw-page-sub">
              Browse the SD card on {name} over FTP. Copies stay inside the PC folder you pick.
            </p>
          </div>
        </header>
        <section className="dw-card" aria-label="Switch files over FTP">
          {capabilities?.probe.ftpd !== true && (
            <p className="dw-note">
              ftpd did not answer on port 5000. Start ftpd on the Switch to browse files and back up saves.
            </p>
          )}
          <SwitchFileBrowser ip={serial} folder={switchFolder} onFolderChosen={onSwitchFolderChosen} />
        </section>
      </div>
    );
  }

  return (
    <div className="fb-page">
      <header className="fb-page-head">
        <h1 className="fb-page-title">Files</h1>
        <p className="fb-page-sub">
          {name} under /sdcard on the left, this PC on the right. Drag between them to copy. Nothing on the phone is
          deleted.
        </p>
      </header>
      <FileBrowser serial={serial} name={name} reachable={reachable} />
    </div>
  );
}
