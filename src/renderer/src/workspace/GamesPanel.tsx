import { useEffect, useState } from "react";
import {
  GAME_CONTROL_KINDS,
  GAME_CONTROL_LABELS,
  activationActive,
  formatGameBinding,
  joystickVectorFromBindings,
  type GameControl,
  type GameProfile,
} from "../../../shared/games.js";
import {
  DEVICE_ORIENTATIONS,
  ORIENTATION_LABELS,
  deviceOrientationSchema,
  type DeviceOrientation,
} from "../../../shared/orientation.js";
import { GameControlEditor } from "../GameControlEditor";
import { formatVersionTime, loadProfileVersions, type GameProfileVersion } from "../gameVersions";
import { Icon } from "../Icons";
import { OrientationMenu } from "../OrientationMenu";
import type { GamesView } from "../useGames";
import type { OrientationView } from "../useOrientation";

function readVersions(packageName: string | undefined): GameProfileVersion[] {
  if (packageName === undefined) return [];
  try {
    return loadProfileVersions(window.localStorage, packageName);
  } catch {
    return [];
  }
}

/** An input tester: shows keys, gamepad buttons and axes, and which mapped control is active. */
function InputTester({ profile }: { profile: GameProfile | undefined }) {
  const [keys, setKeys] = useState<readonly string[]>([]);
  const [buttons, setButtons] = useState<readonly number[]>([]);
  const [axes, setAxes] = useState<readonly number[]>([]);

  useEffect(() => {
    const pressed = new Set<string>();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat) return;
      pressed.add(event.code);
      setKeys([...pressed].toSorted());
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      pressed.delete(event.code);
      setKeys([...pressed].toSorted());
    };
    const onBlur = (): void => {
      pressed.clear();
      setKeys([]);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    let frame = 0;
    const tick = (): void => {
      const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
      const pad = [...pads].find((candidate) => candidate !== null && candidate.connected);
      if (pad !== undefined && pad !== null) {
        setButtons(
          pad.buttons
            .map((button, index) => (button.pressed || button.value > 0.5 ? index : -1))
            .filter((index) => index >= 0),
        );
        setAxes(
          pad.axes
            .map((value, index) => (Math.abs(value) > 0.15 ? index : -1))
            .filter((index) => index >= 0),
        );
      } else {
        setButtons((current) => (current.length === 0 ? current : []));
        setAxes((current) => (current.length === 0 ? current : []));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      cancelAnimationFrame(frame);
    };
  }, []);

  const keySet = new Set(keys);
  const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
  const gamepad = [...pads].find((candidate) => candidate !== null && candidate.connected) ?? undefined;

  const activeControls =
    profile === undefined
      ? []
      : profile.controls.filter((control) => {
          if (control.kind === "joystick") {
            const vector = joystickVectorFromBindings(control.bindings, keySet, gamepad);
            return Math.hypot(vector.x, vector.y) > 0.1;
          }
          return activationActive(control.bindings, keySet, gamepad);
        });

  return (
    <div className="panel-content-inner input-tester" role="tabpanel" aria-label="Input tester">
      <p className="hint">
        Press keys or move a gamepad. The tester shows raw input and which controls in the active profile respond.
      </p>
      <div className="card mini-rows">
        <div className="mini-row">
          <span className="mv">Keys</span>
          <span className="mk">{keys.length === 0 ? "None" : keys.join(" · ")}</span>
        </div>
        <div className="mini-row">
          <span className="mv">Gamepad buttons</span>
          <span className="mk">{buttons.length === 0 ? "None" : buttons.join(" · ")}</span>
        </div>
        <div className="mini-row">
          <span className="mv">Gamepad axes</span>
          <span className="mk">{axes.length === 0 ? "None" : axes.join(" · ")}</span>
        </div>
        <div className="mini-row">
          <span className="mv">Active controls</span>
          <span className="mk">
            {activeControls.length === 0 ? "None" : activeControls.map((control) => control.label).join(" · ")}
          </span>
        </div>
      </div>
      {profile === undefined ? (
        <p className="small muted">Choose or create a profile to test its bindings.</p>
      ) : (
        <ul className="games-binding-list compact-list">
          {profile.controls.map((control) => (
            <li
              key={control.id}
              className={`games-binding-row${activeControls.some((item) => item.id === control.id) ? " is-active" : ""}`}
            >
              <span className="small">{control.label}</span>
              <span className="small muted">
                {control.bindings.map((binding) => formatGameBinding(binding)).join(" · ") || "Not bound"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The Games mode right panel: profiles, mapping editor, input tester and profile versions. */
export function GamesPanel({ games, orientation }: { games: GamesView; orientation: OrientationView }) {
  const [tab, setTab] = useState<"profile" | "edit" | "test">("profile");
  const [showNew, setShowNew] = useState(false);
  const [newPackage, setNewPackage] = useState("");
  const [newName, setNewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string>();

  const active = games.active;
  const selected = active?.controls.find((control) => control.id === games.selectedControlId);
  const unboundControls = active?.controls.filter((control) => control.bindings.length === 0).length ?? 0;
  const cannotSave = unboundControls > 0 || active?.name.trim() === "";
  const versions = readVersions(active?.package);

  const switchTab = (next: "profile" | "edit" | "test"): void => {
    setTab(next);
    games.setEditing(next === "edit");
  };

  const openNewForm = (packageName: string): void => {
    setShowNew(true);
    setNewPackage(packageName);
    setNewName("");
    setConfirmDelete(undefined);
  };

  const submitNew = (): void => {
    if (games.createProfile(newPackage.trim(), newName.trim())) {
      setShowNew(false);
      setNewPackage("");
      setNewName("");
      setTab("edit");
      games.setEditing(true);
    }
  };

  const saveWithVersion = async (): Promise<void> => {
    await games.saveProfile();
  };

  return (
    <div className="panel-stack games-panel-shell">
      <header className="panel-head">
        <div className="games-panel-head">
          <div>
            <h2>Games</h2>
            <p>Play with a keyboard, mouse or gamepad.</p>
          </div>
          <OrientationMenu
            orientation={orientation.orientation}
            disabled={orientation.pending}
            pending={orientation.pending}
            label="Rotate"
            compact
            onSelect={(next) => void orientation.setOrientation(next)}
          />
        </div>
      </header>
      <div className="panel-tabs" role="tablist" aria-label="Games sections">
        <button type="button" role="tab" aria-selected={tab === "profile"} onClick={() => switchTab("profile")}>
          Profile
        </button>
        <button type="button" role="tab" aria-selected={tab === "edit"} onClick={() => switchTab("edit")}>
          Mapping
        </button>
        <button type="button" role="tab" aria-selected={tab === "test"} onClick={() => switchTab("test")}>
          Input test
        </button>
      </div>

      {games.error !== undefined && (
        <p className="small error-text" role="alert">
          {games.error}
        </p>
      )}
      {games.notice !== undefined && (
        <p className="small muted" role="status">
          {games.notice}
        </p>
      )}

      {tab === "profile" && (
        <div className="panel-content" role="tabpanel" aria-label="Game profiles">
          <section className="panel-section">
            <div className="section-label">
              <span>Current app</span>
              <span className="label-extra">
                <code className="code">{games.foregroundPackage ?? "not detected"}</code>
              </span>
            </div>
            <div className="games-actions">
              <button
                type="button"
                className="btn xs primary"
                onClick={() => openNewForm(games.foregroundPackage ?? "")}
              >
                New profile
              </button>
              <button
                type="button"
                className="btn xs"
                onClick={() => {
                  setShowNew(false);
                  void games.importProfile();
                }}
              >
                Import
              </button>
              <button type="button" className="btn link-muted" onClick={games.refresh}>
                Refresh
              </button>
            </div>
            {games.profiles.length === 0 ? (
              <p className="small muted">No game profiles saved yet. Detect the app on the phone, or create one above.</p>
            ) : (
              <label className="field">
                <span className="small muted">Saved profiles ({games.profiles.length})</span>
                <select
                  className="input"
                  value={active?.package ?? ""}
                  onChange={(event) => games.selectProfile(event.target.value)}
                >
                  <option value="">Choose a profile</option>
                  {games.profiles.map((profile) => (
                    <option key={profile.package} value={profile.package}>
                      {profile.name} · {profile.package}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </section>

          {showNew && (
            <form
              className="games-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitNew();
              }}
            >
              <label className="games-field small">
                App package
                <input
                  type="text"
                  value={newPackage}
                  maxLength={200}
                  placeholder="com.example.game"
                  onChange={(event) => setNewPackage(event.target.value)}
                />
              </label>
              <label className="games-field small">
                Profile name
                <input
                  type="text"
                  value={newName}
                  maxLength={100}
                  placeholder="Example game"
                  onChange={(event) => setNewName(event.target.value)}
                />
              </label>
              <div className="games-actions">
                <button
                  type="submit"
                  className="btn xs primary"
                  disabled={newPackage.trim() === "" || newName.trim() === ""}
                >
                  Create profile
                </button>
                <button type="button" className="btn xs" onClick={() => setShowNew(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          {active !== undefined && (
            <section className="panel-section" aria-label="Active game profile">
              <div className="section-label">
                <span>Profile</span>
                <span className="label-extra">{games.dirty ? "Unsaved changes" : "Saved"}</span>
              </div>
              <label className="games-field small">
                Profile name
                <input
                  type="text"
                  value={active.name}
                  maxLength={100}
                  onChange={(event) => games.renameProfile(event.target.value)}
                />
              </label>
              <label className="games-field small">
                Preferred orientation
                <select
                  value={active.orientation ?? ""}
                  onChange={(event) => {
                    const raw = event.target.value;
                    const parsed = raw === "" ? undefined : deviceOrientationSchema.safeParse(raw);
                    const next: DeviceOrientation | undefined = parsed?.success === true ? parsed.data : undefined;
                    games.setOrientation(next);
                  }}
                >
                  <option value="">No preference</option>
                  {DEVICE_ORIENTATIONS.map((value) => (
                    <option key={value} value={value}>
                      {ORIENTATION_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <p className="hint">Applied when this profile is used in Games mode.</p>
              <div className="games-actions">
                <button
                  type="button"
                  className="btn xs primary"
                  disabled={!games.dirty || cannotSave}
                  onClick={() => void saveWithVersion()}
                >
                  Save profile
                </button>
                <button type="button" className="btn xs" onClick={() => void games.exportProfile()}>
                  Export
                </button>
                <button
                  type="button"
                  className="btn link-muted danger"
                  onClick={() => setConfirmDelete(active.package)}
                >
                  Delete
                </button>
              </div>
              {unboundControls > 0 && (
                <p className="small error-text">
                  {unboundControls === 1 ? "One control has no binding." : `${unboundControls} controls have no binding.`}{" "}
                  Open Mapping to bind them.
                </p>
              )}
              {confirmDelete === active.package && (
                <div className="games-form">
                  <p className="small">Delete this profile? This cannot be undone.</p>
                  <div className="games-actions">
                    <button type="button" className="btn xs" onClick={() => setConfirmDelete(undefined)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => {
                        setConfirmDelete(undefined);
                        void games.deleteProfile(active.package);
                      }}
                    >
                      Delete profile
                    </button>
                  </div>
                </div>
              )}
              <details className="panel-disclosure">
                <summary>Versions ({versions.length})</summary>
                {versions.length === 0 ? (
                  <p className="small muted">Saved versions appear here after you save the profile.</p>
                ) : (
                  <ul className="games-binding-list">
                    {versions.slice(0, 4).map((version, index) => (
                      <li key={`${version.savedAt}-${index}`} className="games-binding-row">
                        <span className="small">{formatVersionTime(version.savedAt)}</span>
                        <button
                          type="button"
                          className="btn xs"
                          onClick={() => games.restoreVersion(version.profile, version.savedAt)}
                        >
                          Restore
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="hint">
                  <Icon name="layers" size="xs" /> Version {active.schemaVersion} profiles are kept on this computer.
                </p>
              </details>
            </section>
          )}
        </div>
      )}

      {tab === "edit" && (
        <div className="panel-content" role="tabpanel" aria-label="Control mapping">
          {active === undefined ? (
            <p className="small muted">Choose or create a profile first, then add controls.</p>
          ) : (
            <>
              <div className="section-label">
                <span>Controls</span>
                <span className="label-extra">{active.controls.length}</span>
              </div>
              <div className="games-actions">
                {GAME_CONTROL_KINDS.map((kind) => (
                  <button key={kind} type="button" className="btn xs" onClick={() => games.addControl(kind)}>
                    Add {GAME_CONTROL_LABELS[kind].toLowerCase()}
                  </button>
                ))}
              </div>
              {active.controls.length === 0 ? (
                <p className="small muted">
                  No controls yet. Add one above, then drag it on the screen and bind a key or gamepad input.
                </p>
              ) : (
                <label className="games-field small">
                  Control
                  <select
                    value={games.selectedControlId ?? ""}
                    onChange={(event) => games.selectControl(event.target.value === "" ? undefined : event.target.value)}
                  >
                    <option value="">Choose a control to edit</option>
                    {active.controls.map((control: GameControl) => (
                      <option key={control.id} value={control.id}>
                        {control.label} · {GAME_CONTROL_LABELS[control.kind]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {selected !== undefined && (
                <GameControlEditor
                  key={selected.id}
                  control={selected}
                  onChange={games.updateControl}
                  onRemove={() => games.removeControl(selected.id)}
                />
              )}
              <div className="panel-foot">
                <button
                  type="button"
                  className="btn primary block"
                  disabled={!games.dirty || cannotSave}
                  onClick={() => void saveWithVersion()}
                >
                  Save profile
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {tab === "test" && <InputTester profile={active} />}

      <div className="panel-foot">
        <p className="hint foot-note">
          Game macros and agent game tools are planned. Agents can watch this screen but cannot play yet.
        </p>
      </div>
    </div>
  );
}
