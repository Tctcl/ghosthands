import type { DeviceListResult } from "../../shared/api.js";
import type { CameraModeState } from "../../shared/camera.js";
import type { Device } from "../../shared/devices.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { ActivityList } from "./ActivityList";
import { AdbSetup } from "./AdbSetup";
import { AgentsPanel } from "./AgentsPanel";
import { DeviceRow } from "./DeviceRow";
import type { AgentsView } from "./useAgents";

export function Sidebar({
  result,
  devices,
  openScreens,
  rooms,
  onOpen,
  agents,
  camera,
  onConfigureAgents,
  onCheckConnection,
}: {
  result: DeviceListResult | undefined;
  devices: readonly Device[];
  openScreens: readonly { readonly serial: string; readonly display: string }[];
  rooms: readonly Room[];
  onOpen: (serial: string, display?: string, room?: Room) => void;
  agents: AgentsView;
  camera: CameraModeState | undefined;
  onConfigureAgents: () => void;
  onCheckConnection: () => void;
}) {
  const hasOpen = (serial: string, display: string) =>
    openScreens.some((screen) => screen.serial === serial && screen.display === display);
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
                open={hasOpen(device.serial, MAIN_DISPLAY)}
                live={camera?.running === true && camera.serial === device.serial}
                onOpen={() => onOpen(device.serial)}
              />
            ))}
          </ul>
        )}
        <button type="button" className="button compact sidebar-check" onClick={onCheckConnection}>
          Check connection
        </button>
      </div>
      <div className="panel-section">
        <div className="section-head">
          <span className="label">Rooms</span>
          <span className="small">{rooms.length}</span>
        </div>
        {rooms.length === 0 ? (
          <p className="small muted room-empty">No rooms open. An agent can open one with open_room.</p>
        ) : (
          <ul className="room-list">
            {rooms.map((room) => {
              const display = room.fallback ? MAIN_DISPLAY : room.display;
              const current = hasOpen(room.serial, display);
              return (
                <li key={room.id}>
                  <button
                    type="button"
                    className="device room-row"
                    aria-current={current}
                    onClick={() => onOpen(room.serial, display, room.fallback ? undefined : room)}
                  >
                    <span className="name">{room.id}</span>
                    <span className="chip label">
                      <span className={`dot ${room.fallback ? "warn" : "ready"}`} />
                      {room.fallback ? "Main screen" : "Virtual"}
                    </span>
                    <span className="serial code">{room.app}</span>
                    {room.fallback && room.message !== undefined && (
                      <span className="small muted room-fallback-message">{room.message}</span>
                    )}
                  </button>
                </li>
              );
            })}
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
