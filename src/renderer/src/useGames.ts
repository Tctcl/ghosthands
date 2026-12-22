import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  gameProfileSchema,
  type GameControl,
  type GameControlKind,
  type GameProfile,
} from "../../shared/games.js";
import type { DeviceOrientation } from "../../shared/orientation.js";
import { createDefaultControl } from "./gameDefaults";
import { pushProfileVersion } from "./gameVersions";

export interface GamesView {
  readonly profiles: readonly GameProfile[];
  readonly active: GameProfile | undefined;
  readonly dirty: boolean;
  readonly editing: boolean;
  readonly selectedControlId: string | undefined;
  readonly foregroundPackage: string | undefined;
  readonly error: string | undefined;
  readonly notice: string | undefined;
  readonly refresh: () => void;
  readonly setEditing: (editing: boolean) => void;
  readonly selectProfile: (packageName: string) => void;
  readonly createProfile: (packageName: string, name: string) => boolean;
  readonly renameProfile: (name: string) => void;
  readonly deleteProfile: (packageName: string) => Promise<void>;
  readonly saveProfile: () => Promise<boolean>;
  readonly importProfile: () => Promise<void>;
  readonly exportProfile: () => Promise<void>;
  readonly addControl: (kind: GameControlKind) => void;
  readonly selectControl: (id: string | undefined) => void;
  readonly updateControl: (control: GameControl) => void;
  readonly removeControl: (id: string) => void;
  readonly setOrientation: (orientation: DeviceOrientation | undefined) => void;
  readonly restoreVersion: (profile: GameProfile, savedAt: string) => void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function issueText(error: { readonly issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[] }): string {
  const issue = error.issues[0];
  if (issue === undefined) return "That is not a valid game profile.";
  const where = issue.path.map(String).join(".");
  return where === "" ? issue.message : `${where}: ${issue.message}`;
}

function sorted(profiles: readonly GameProfile[]): GameProfile[] {
  return [...profiles].toSorted((a, b) => a.name.localeCompare(b.name) || a.package.localeCompare(b.package));
}

function cloneProfile(profile: GameProfile): GameProfile {
  return gameProfileSchema.parse(profile);
}

/** The saved game profiles and the profile the Games mode is editing or playing. */
export function useGames(
  serial: string | undefined,
  enabled: boolean,
  onApplyOrientation?: (orientation: DeviceOrientation) => void,
): GamesView {
  const [profiles, setProfiles] = useState<readonly GameProfile[]>([]);
  const [active, setActive] = useState<GameProfile>();
  const [baseline, setBaseline] = useState("");
  const [editing, setEditing] = useState(true);
  const [selectedControlId, setSelectedControlId] = useState<string>();
  const [foregroundPackage, setForegroundPackage] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const lastAutoPackage = useRef<string | undefined>(undefined);
  const applyOrientation = useRef(onApplyOrientation);
  useEffect(() => {
    applyOrientation.current = onApplyOrientation;
  }, [onApplyOrientation]);

  const load = useCallback(async (): Promise<GameProfile[]> => {
    try {
      const next = await window.ghosthands.listGameProfiles();
      setProfiles(next);
      return next;
    } catch (cause) {
      setError(errorText(cause));
      return [];
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.listGameProfiles().then(
      (next) => {
        if (!cancelled) setProfiles(next);
      },
      (cause: unknown) => {
        if (!cancelled) setError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = useMemo(() => active !== undefined && baseline !== JSON.stringify(active), [active, baseline]);

  useEffect(() => {
    if (!enabled || serial === undefined) return;
    let cancelled = false;
    const poll = async (): Promise<void> => {
      try {
        const result = await window.ghosthands.gameForegroundApp(serial);
        if (cancelled || !result.ok) return;
        setForegroundPackage(result.package);
        const packageName = result.package;
        if (packageName === undefined || lastAutoPackage.current === packageName) return;
        const match = profiles.find((profile) => profile.package === packageName);
        if (match === undefined) return;
        lastAutoPackage.current = packageName;
        if (dirty) return;
        const clone = cloneProfile(match);
        setActive(clone);
        setBaseline(JSON.stringify(clone));
        setSelectedControlId(undefined);
      } catch {
        // The screen still works without the automatic package hint.
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled, serial, profiles, dirty]);

  // A profile's preferred orientation is applied whenever the profile becomes active in Games mode.
  const activePackage = active?.package;
  const activeOrientation = active?.orientation;
  useEffect(() => {
    if (!enabled || serial === undefined || activePackage === undefined || activeOrientation === undefined) return;
    applyOrientation.current?.(activeOrientation);
  }, [enabled, serial, activePackage, activeOrientation]);

  const refresh = useCallback(() => {
    void load();
  }, [load]);

  const selectProfile = (packageName: string): void => {
    const found = profiles.find((profile) => profile.package === packageName);
    if (found === undefined) return;
    const clone = cloneProfile(found);
    setActive(clone);
    setBaseline(JSON.stringify(clone));
    setSelectedControlId(undefined);
    setError(undefined);
    setNotice(undefined);
  };

  const createProfile = (packageName: string, name: string): boolean => {
    const parsed = gameProfileSchema.safeParse({ package: packageName, name, controls: [] });
    if (!parsed.success) {
      setError(issueText(parsed.error));
      return false;
    }
    if (profiles.some((profile) => profile.package === parsed.data.package)) {
      setError(`A profile for ${parsed.data.package} is already saved. Open it from the list.`);
      return false;
    }
    lastAutoPackage.current = parsed.data.package;
    setActive(parsed.data);
    setBaseline("");
    setEditing(true);
    setSelectedControlId(undefined);
    setError(undefined);
    setNotice(undefined);
    return true;
  };

  const renameProfile = (name: string): void => {
    setActive((previous) => (previous === undefined ? previous : { ...previous, name }));
  };

  const saveProfile = async (): Promise<boolean> => {
    if (active === undefined) return false;
    const result = await window.ghosthands.saveGameProfile(active);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    const saved = cloneProfile(result.profile);
    setProfiles((previous) => sorted([...previous.filter((profile) => profile.package !== saved.package), saved]));
    setActive(saved);
    setBaseline(JSON.stringify(saved));
    try {
      pushProfileVersion(window.localStorage, saved);
    } catch {
      // Version history is optional.
    }
    setError(undefined);
    setNotice(`Saved the profile for ${saved.package}.`);
    return true;
  };

  const deleteProfile = async (packageName: string): Promise<void> => {
    const result = await window.ghosthands.deleteGameProfile(packageName);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setProfiles((previous) => previous.filter((profile) => profile.package !== packageName));
    if (active?.package === packageName) {
      setActive(undefined);
      setBaseline("");
      setSelectedControlId(undefined);
    }
    if (lastAutoPackage.current === packageName) lastAutoPackage.current = undefined;
    setError(undefined);
    setNotice(`Deleted the profile for ${packageName}.`);
  };

  const importProfile = async (): Promise<void> => {
    const result = await window.ghosthands.importGameProfile();
    if (!result.ok) {
      if (result.cancelled !== true) setError(result.error);
      return;
    }
    const imported = cloneProfile(result.profile);
    setProfiles((previous) => sorted([...previous.filter((profile) => profile.package !== imported.package), imported]));
    setActive(imported);
    setBaseline(JSON.stringify(imported));
    setEditing(true);
    setSelectedControlId(undefined);
    lastAutoPackage.current = imported.package;
    setError(undefined);
    setNotice(`Imported ${imported.name} for ${imported.package}.`);
  };

  const exportProfile = async (): Promise<void> => {
    if (active === undefined) return;
    const packageName = active.package;
    if (dirty) {
      const saved = await saveProfile();
      if (!saved) return;
    }
    const result = await window.ghosthands.exportGameProfile(packageName);
    if (!result.ok) {
      if (result.cancelled !== true) setError(result.error);
      return;
    }
    setError(undefined);
    setNotice(`Exported the profile to ${result.path}.`);
  };

  const addControl = (kind: GameControlKind): void => {
    if (active === undefined) return;
    const control = createDefaultControl(kind, active.controls);
    setActive({ ...active, controls: [...active.controls, control] });
    setSelectedControlId(control.id);
    setEditing(true);
  };

  const updateControl = (control: GameControl): void => {
    setActive((previous) =>
      previous === undefined
        ? previous
        : { ...previous, controls: previous.controls.map((item) => (item.id === control.id ? control : item)) },
    );
  };

  const removeControl = (id: string): void => {
    setActive((previous) =>
      previous === undefined ? previous : { ...previous, controls: previous.controls.filter((item) => item.id !== id) },
    );
    setSelectedControlId((current) => (current === id ? undefined : current));
  };

  const setOrientation = (orientation: DeviceOrientation | undefined): void => {
    setActive((previous) => {
      if (previous === undefined) return previous;
      const next: GameProfile = { ...previous };
      if (orientation === undefined) delete next.orientation;
      else next.orientation = orientation;
      return next;
    });
  };

  const restoreVersion = (profile: GameProfile, savedAt: string): void => {
    const clone = cloneProfile(profile);
    setActive(clone);
    setBaseline(JSON.stringify(clone));
    setEditing(true);
    setSelectedControlId(undefined);
    setError(undefined);
    setNotice(`Restored the version from ${savedAt}.`);
  };

  return {
    profiles,
    active,
    dirty,
    editing,
    selectedControlId,
    foregroundPackage,
    error,
    notice,
    refresh,
    setEditing,
    selectProfile,
    createProfile,
    renameProfile,
    deleteProfile,
    saveProfile,
    importProfile,
    exportProfile,
    addControl,
    selectControl: setSelectedControlId,
    updateControl,
    removeControl,
    setOrientation,
    restoreVersion,
  };
}
