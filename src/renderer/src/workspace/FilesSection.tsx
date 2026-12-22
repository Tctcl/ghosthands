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
  return (
    <div className="dw-page">
      <header className="dw-page-head">
        <div className="dw-page-copy">
          <h1 className="dw-page-title">Files</h1>
          <p className="dw-page-sub">
            {isSwitch
              ? `Browse the SD card on ${name} over FTP. Copies stay inside the PC folder you pick.`
              : `The phone under /sdcard on the left, a folder you pick on this PC on the right. Drag between them to copy; Ghosthands never deletes anything on the phone.`}
          </p>
        </div>
      </header>

      {isSwitch ? (
        <section className="dw-card" aria-label="Switch files over FTP">
          {capabilities?.probe.ftpd !== true && (
            <p className="dw-note">
              ftpd did not answer on port 5000. Start ftpd on the Switch to browse files and back up saves.
            </p>
          )}
          <SwitchFileBrowser ip={serial} folder={switchFolder} onFolderChosen={onSwitchFolderChosen} />
        </section>
      ) : (
        <FileBrowser serial={serial} name={name} reachable={reachable} />
      )}
    </div>
  );
}
