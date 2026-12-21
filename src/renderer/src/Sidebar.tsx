import type { DeviceListResult } from "../../shared/api.js";
import type { Device } from "../../shared/devices.js";
import { ActivityList } from "./ActivityList";
import { AdbSetup } from "./AdbSetup";
import { AgentsPanel } from "./AgentsPanel";
import { DeviceRow } from "./DeviceRow";
import type { AgentsView } from "./useAgents";

export function Sidebar({
  result,
  devices,
  openSerials,
  onOpen,
  agents,
  onConfigureAgents,
}: {
  result: DeviceListResult | undefined;
  devices: readonly Device[];
  openSerials: readonly string[];
  onOpen: (serial: string) => void;
  agents: AgentsView;
  onConfigureAgents: () => void;
}) {
  return (
    <aside className="sidebar">
      <div className="panel-section">
        <div className="section-head">
          <span className="label">Devices</span>
          <span className="small">{devices.length}</span>
        </div>
        {result?.ok === false ? (
          <AdbSetup error={result.error} />
        ) : (
          <ul className="device-list">
            {devices.map((device) => (
              <DeviceRow
                key={device.serial}
                device={device}
                open={openSerials.includes(device.serial)}
                onOpen={() => onOpen(device.serial)}
              />
            ))}
          </ul>
        )}
      </div>
      <AgentsPanel state={agents.state} onConfigureAgents={onConfigureAgents} />
      <div className="panel-section activity-section">
        <div className="section-head">
          <span className="label">Activity</span>
        </div>
        <ActivityList activity={agents.activity} />
      </div>
    </aside>
  );
}
