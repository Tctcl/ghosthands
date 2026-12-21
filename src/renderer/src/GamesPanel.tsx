import { useState } from "react";
import { GAME_CONTROL_KINDS, GAME_CONTROL_LABELS, formatGameBinding } from "../../shared/games.js";
import { GameControlEditor } from "./GameControlEditor";
import type { GamesView } from "./useGames";

/** The Games mode panel: profiles per app package, the control editor and play hints. */
export function GamesPanel({ games }: { games: GamesView }) {
  const [showNew, setShowNew] = useState(false);
  const [newPackage, setNewPackage] = useState("");
  const [newName, setNewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string>();

  const active = games.active;
  const selected = active?.controls.find((control) => control.id === games.selectedControlId);
  const unboundControls = active?.controls.filter((control) => control.bindings.length === 0).length ?? 0;
  const cannotSave = unboundControls > 0 || active?.name.trim() === "";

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
    }
  };

  return (
    <aside className="games-panel" aria-label="Games">
      <header className="games-head">
        <h2 className="tile-title">Games</h2>
        <span className="small muted">{games.profiles.length} profiles</span>
      </header>

      <div className="games-current">
        <span className="small muted">Current app</span>
        <code className="code">{games.foregroundPackage ?? "not detected"}</code>
      </div>

      <div className="games-actions">
        <button
          type="button"
          className="button compact primary"
          onClick={() => openNewForm(games.foregroundPackage ?? "")}
        >
          New profile
        </button>
        <button
          type="button"
          className="button compact"
          onClick={() => {
            setShowNew(false);
            void games.importProfile();
          }}
        >
          Import profile
        </button>
        <button type="button" className="link-button" onClick={games.refresh}>
          Refresh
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
              className="button compact primary"
              disabled={newPackage.trim() === "" || newName.trim() === ""}
            >
              Create profile
            </button>
            <button type="button" className="button compact" onClick={() => setShowNew(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <section className="games-section" aria-label="Saved profiles">
        <div className="section-head">
          <span className="label">Profiles</span>
        </div>
        {games.profiles.length === 0 ? (
          <p className="small muted games-note">
            No game profiles saved yet. Detect the app on the phone, or type its package name above.
          </p>
        ) : (
          <ul className="games-profile-list">
            {games.profiles.map((profile) => (
              <li key={profile.package}>
                <button
                  type="button"
                  className="games-profile-button"
                  aria-current={active?.package === profile.package ? "true" : undefined}
                  onClick={() => games.selectProfile(profile.package)}
                >
                  <span>{profile.name}</span>
                  <code className="code muted">{profile.package}</code>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {active === undefined ? (
        <p className="small muted games-note">
          Choose a profile from the list, or create one for the current app.
        </p>
      ) : (
        <section className="games-section" aria-label="Active game profile">
          <div className="games-head">
            <h3 className="tile-title">{active.name.trim() === "" ? "Untitled profile" : active.name}</h3>
            <span className="small muted">{games.dirty ? "Unsaved changes" : "Saved"}</span>
          </div>
          <code className="code muted">{active.package}</code>

          <label className="games-field small">
            Profile name
            <input
              type="text"
              value={active.name}
              maxLength={100}
              onChange={(event) => games.renameProfile(event.target.value)}
            />
          </label>

          <div className="games-actions">
            <button
              type="button"
              className="button compact primary"
              disabled={!games.dirty || cannotSave}
              onClick={() => void games.saveProfile()}
            >
              Save profile
            </button>
            <button type="button" className="button compact" onClick={() => void games.exportProfile()}>
              Export profile
            </button>
            <button
              type="button"
              className="link-button danger"
              onClick={() => setConfirmDelete(active.package)}
            >
              Delete
            </button>
          </div>
          {unboundControls > 0 && (
            <p className="small error-text">
              {unboundControls === 1 ? "One control has no binding." : `${unboundControls} controls have no binding.`} Select
              each and add a key or gamepad binding before saving.
            </p>
          )}

          {confirmDelete === active.package && (
            <div className="games-form">
              <p className="small">Delete this profile? This cannot be undone.</p>
              <div className="games-actions">
                <button type="button" className="button compact" onClick={() => setConfirmDelete(undefined)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="button compact"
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

          <div className="games-mode-switch" role="group" aria-label="Game mode">
            <button type="button" aria-pressed={!games.editing} onClick={() => games.setEditing(false)}>
              Play
            </button>
            <button type="button" aria-pressed={games.editing} onClick={() => games.setEditing(true)}>
              Edit controls
            </button>
          </div>

          {games.editing ? (
            <section className="games-section" aria-label="Controls">
              <div className="section-head">
                <span className="label">Controls</span>
                <span className="small muted">{active.controls.length}</span>
              </div>
              <div className="games-actions">
                {GAME_CONTROL_KINDS.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className="button compact"
                    onClick={() => games.addControl(kind)}
                  >
                    Add {GAME_CONTROL_LABELS[kind].toLowerCase()}
                  </button>
                ))}
              </div>
              {active.controls.length === 0 ? (
                <p className="small muted games-note">
                  No controls yet. Add one above, then drag it on the screen and bind a key or gamepad input.
                </p>
              ) : (
                <ul className="games-control-list">
                  {active.controls.map((control) => (
                    <li key={control.id}>
                      <button
                        type="button"
                        className="games-control-button"
                        aria-pressed={control.id === games.selectedControlId}
                        onClick={() => games.selectControl(control.id)}
                      >
                        <span>{control.label}</span>
                        <span className="small muted">{GAME_CONTROL_LABELS[control.kind]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {selected !== undefined && (
                <GameControlEditor
                  key={selected.id}
                  control={selected}
                  onChange={games.updateControl}
                  onRemove={() => games.removeControl(selected.id)}
                />
              )}
            </section>
          ) : (
            <section className="games-section" aria-label="Play">
              <p className="small muted games-note">
                {active.controls.some((control) => control.kind === "mouse_look")
                  ? "Click the screen to lock the mouse. Esc or the bound key releases pointer lock."
                  : "Use the bound keys and gamepad controls on the screen."}
              </p>
              {active.controls.length === 0 ? (
                <p className="small muted games-note">No controls yet. Switch to Edit controls to add some.</p>
              ) : (
                <ul className="games-control-list">
                  {active.controls.map((control) => (
                    <li key={control.id} className="games-binding-row">
                      <span className="small">{control.label}</span>
                      <span className="small muted">
                        {control.bindings.map((binding) => formatGameBinding(binding)).join(" · ") || "Not bound"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </section>
      )}
    </aside>
  );
}
