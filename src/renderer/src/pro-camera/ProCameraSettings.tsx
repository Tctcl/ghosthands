import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { Lens, ProChange, ProSettings } from "../../../shared/pro-camera.js";
import { Icon } from "../Icons";
import { SELF_TIMER_OPTIONS, formatBurst, photoFormatsFor } from "./photo";
import {
  BUILTIN_PRESETS,
  MAX_PRESET_NAME,
  applyBuiltinPreset,
  applySavedPreset,
  resetSettings,
} from "./presets";
import {
  bitrateOptions,
  canUseEv,
  focusStops,
  focusValueText,
  formatBitrateValue,
  formatEv,
  formatFocusDistance,
  formatResolution,
  formatZoom,
  frameRatesFor,
  isoStops,
  isoValueText,
  lensButtonLabel,
  lensButtonTitle,
  nearestStopIndex,
  processingLabel,
  shutterStops,
  shutterValueText,
  stabilizationLabel,
  stopAtIndex,
  whiteBalanceLabel,
} from "./scales";
import type { ProCameraController } from "./useProCamera";

function SliderControl({
  id,
  label,
  valueText,
  ariaValueText,
  min,
  max,
  step,
  value,
  onChange,
  auto,
  onAuto,
  disabled = false,
}: {
  readonly id: string;
  readonly label: string;
  readonly valueText: string;
  readonly ariaValueText?: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly auto?: boolean;
  readonly onAuto?: () => void;
  readonly disabled?: boolean;
}) {
  return (
    <div className="pro-cam-field">
      <div className="pro-cam-field-head">
        <label htmlFor={id} className="pro-cam-field-label">
          {label}
        </label>
        <span className="pro-cam-field-value">{valueText}</span>
        {onAuto !== undefined && (
          <button
            type="button"
            className={auto === true ? "pro-cam-chip is-active" : "pro-cam-chip"}
            aria-pressed={auto === true}
            aria-label={`${label} auto`}
            onClick={onAuto}
          >
            Auto
          </button>
        )}
      </div>
      <input
        id={id}
        type="range"
        className="pro-cam-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={ariaValueText ?? valueText}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function SelectRow({
  label,
  value,
  onChange,
  children,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
}) {
  return (
    <label className="pro-cam-field pro-cam-select">
      <span className="pro-cam-field-label">{label}</span>
      <select className="pro-cam-input" value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </label>
  );
}

function CheckRow({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly disabled?: boolean;
}) {
  return (
    <label className="pro-cam-check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function Group({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const id = useId();
  return (
    <section className="pro-cam-group" aria-labelledby={id}>
      <h3 id={id} className="label pro-cam-group-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function ProCameraSettings({
  id = "pro-cam-settings",
  controller,
  settings,
  lens,
  onClose,
}: {
  readonly id?: string;
  readonly controller: ProCameraController;
  readonly settings: ProSettings;
  readonly lens: Lens;
  readonly onClose: () => void;
}) {
  const prefix = useId();
  const [presetName, setPresetName] = useState("");
  const measured = controller.measured;
  const change = controller.change;

  const isoScale =
    lens.iso === undefined
      ? []
      : isoStops(lens, typeof settings.iso === "number" ? settings.iso : measured?.iso);
  const isoValue =
    typeof settings.iso === "number" ? settings.iso : measured?.iso ?? isoScale[0] ?? 1;

  const shutterScale =
    lens.shutterNs === undefined
      ? []
      : shutterStops(lens, typeof settings.shutterNs === "number" ? settings.shutterNs : measured?.shutterNs);
  const shutterValue =
    typeof settings.shutterNs === "number"
      ? settings.shutterNs
      : measured?.shutterNs ?? shutterScale[0] ?? 1_000_000;

  const focusScale =
    lens.nearestFocus > 0
      ? focusStops(
          lens.nearestFocus,
          typeof settings.focus === "number" ? settings.focus : measured?.focus,
        )
      : [];
  const focusValue =
    typeof settings.focus === "number" ? settings.focus : measured?.focus ?? focusScale[0] ?? 0;

  const selectedVideo =
    lens.video.find((entry) => entry.width === settings.width && entry.height === settings.height) ?? lens.video[0];
  const fpsOptions = frameRatesFor(selectedVideo?.maxFps ?? settings.fps, settings.fps);
  const bitrates = bitrateOptions(settings.bitRate);
  const wbPresets = lens.whiteBalance;
  const kelvinValue = typeof settings.whiteBalance === "number" ? settings.whiteBalance : 5_000;
  const processingOptions = lens.processing;
  const stabilizationOptions = lens.stabilization;
  const photoFormats = photoFormatsFor(lens);
  const videos =
    lens.video.some((entry) => entry.width === settings.width && entry.height === settings.height) || lens.video.length === 0
      ? lens.video
      : [{ width: settings.width, height: settings.height, maxFps: settings.fps }, ...lens.video];
  const processingShown = processingOptions.length > 1;
  const noiseOptions = processingOptions.includes(settings.noiseReduction)
    ? processingOptions
    : [settings.noiseReduction, ...processingOptions];
  const sharpeningOptions = processingOptions.includes(settings.sharpening)
    ? processingOptions
    : [settings.sharpening, ...processingOptions];
  const stabilizationShown = stabilizationOptions.length > 1;
  const stabilizationChoices = stabilizationOptions.includes(settings.stabilization)
    ? stabilizationOptions
    : [settings.stabilization, ...stabilizationOptions];
  const exposureShown =
    lens.iso !== undefined ||
    lens.shutterNs !== undefined ||
    (lens.ev !== undefined && canUseEv(settings, lens)) ||
    lens.nearestFocus > 0 ||
    lens.focusPoint;

  const savePreset = (event: FormEvent) => {
    event.preventDefault();
    const name = presetName.trim();
    if (name === "") return;
    controller.savePreset(name);
    setPresetName("");
  };

  const applyChange = (next: ProChange) => change(next);

  return (
    <aside id={id} className="pro-cam-settings" role="dialog" aria-labelledby={`${prefix}-title`}>
      <header className="pro-cam-panel-head">
        <h2 id={`${prefix}-title`} className="label pro-cam-panel-title">
          Manual settings
        </h2>
        <div className="pro-cam-panel-actions">
          <button
            type="button"
            className="pro-cam-chip"
            title="Everything back to automatic"
            onClick={() => applyChange(resetSettings(lens, settings))}
          >
            Reset
          </button>
          <button type="button" className="pro-cam-icon-btn" aria-label="Close settings" title="Close settings" onClick={onClose}>
            <Icon name="x" size="sm" />
          </button>
        </div>
      </header>

      {controller.changeError !== undefined && (
        <p className="pro-cam-error small" role="alert">
          {controller.changeError}
        </p>
      )}

      <div className="pro-cam-panel-body">
        <Group title="Presets">
          <div className="pro-cam-preset-row" role="group" aria-label="Ready-made presets">
            {BUILTIN_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                className="pro-cam-chip"
                onClick={() => applyChange(applyBuiltinPreset(preset, settings, lens))}
              >
                {preset.name}
              </button>
            ))}
          </div>
          {controller.presets.length > 0 && (
            <ul className="pro-cam-saved-presets" aria-label="Saved presets">
              {controller.presets.map((preset) => (
                <li key={preset.name} className="pro-cam-saved-preset">
                  <button
                    type="button"
                    className="pro-cam-saved-use"
                    title={`Use ${preset.name}`}
                    onClick={() => applyChange(applySavedPreset(preset, lens))}
                  >
                    {preset.name}
                  </button>
                  <button
                    type="button"
                    className="pro-cam-icon-btn"
                    aria-label={`Delete preset ${preset.name}`}
                    title={`Delete ${preset.name}`}
                    onClick={() => controller.deletePreset(preset.name)}
                  >
                    <Icon name="x" size="xs" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="pro-cam-save-preset" onSubmit={savePreset}>
            <label className="sr-only" htmlFor={`${prefix}-preset-name`}>
              Preset name
            </label>
            <input
              id={`${prefix}-preset-name`}
              className="pro-cam-input"
              value={presetName}
              maxLength={MAX_PRESET_NAME}
              placeholder="Preset name"
              onChange={(event) => setPresetName(event.target.value)}
            />
            <button type="submit" className="pro-cam-chip" disabled={presetName.trim() === ""}>
              Save preset
            </button>
          </form>
        </Group>

        <Group title="Lens">
          <div className="pro-cam-lens-row" role="group" aria-label="Lens">
            {controller.sideLenses.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={entry.id === settings.lens ? "pro-cam-chip is-active" : "pro-cam-chip"}
                aria-pressed={entry.id === settings.lens}
                title={lensButtonTitle(entry, controller.lenses)}
                onClick={() => change({ lens: entry.id })}
              >
                {lensButtonLabel(entry, controller.lenses)}
              </button>
            ))}
          </div>
        </Group>

        {exposureShown && (
          <Group title="Exposure">
            {lens.iso !== undefined && isoScale.length > 0 && (
              <>
                <SliderControl
                  id={`${prefix}-iso`}
                  label="ISO"
                  valueText={isoValueText(settings.iso, measured)}
                  min={0}
                  max={isoScale.length - 1}
                  step={1}
                  value={nearestStopIndex(isoScale, isoValue)}
                  auto={settings.iso === "auto"}
                  onAuto={() => change({ iso: "auto" })}
                  onChange={(index) => {
                    const next = stopAtIndex(isoScale, index);
                    if (next !== undefined) change({ iso: Math.round(next) });
                  }}
                />
                <p className="small muted pro-cam-note">Includes the phone's brightening after the sensor.</p>
              </>
            )}
            {lens.shutterNs !== undefined && shutterScale.length > 0 && (
              <SliderControl
                id={`${prefix}-shutter`}
                label="Shutter"
                valueText={shutterValueText(settings.shutterNs, measured)}
                min={0}
                max={shutterScale.length - 1}
                step={1}
                value={nearestStopIndex(shutterScale, shutterValue)}
                auto={settings.shutterNs === "auto"}
                onAuto={() => change({ shutterNs: "auto" })}
                onChange={(index) => {
                  const next = stopAtIndex(shutterScale, index);
                  if (next !== undefined) change({ shutterNs: Math.round(next) });
                }}
              />
            )}
            {lens.ev !== undefined && canUseEv(settings, lens) && (
              <SliderControl
                id={`${prefix}-ev`}
                label="Exposure"
                valueText={formatEv(settings.ev)}
                min={lens.ev.min}
                max={lens.ev.max}
                step={lens.ev.step}
                value={settings.ev}
                onChange={(value) => change({ ev: value })}
              />
            )}
            {(lens.nearestFocus > 0 || lens.focusPoint) && (
              <>
                {lens.nearestFocus > 0 && focusScale.length > 0 && (
                  <SliderControl
                    id={`${prefix}-focus`}
                    label="Focus"
                    valueText={focusValueText(settings.focus, measured)}
                    min={0}
                    max={focusScale.length - 1}
                    step={1}
                    value={nearestStopIndex(focusScale, focusValue)}
                    auto={settings.focus === "auto"}
                    onAuto={() => change({ focus: "auto" })}
                    onChange={(index) => {
                      const next = stopAtIndex(focusScale, index);
                      if (next !== undefined) change({ focus: next });
                    }}
                  />
                )}
                {lens.nearestFocus <= 0 && (
                  <div className="pro-cam-field">
                    <div className="pro-cam-field-head">
                      <span className="pro-cam-field-label">Focus</span>
                      <span className="pro-cam-field-value">{focusValueText(settings.focus, measured)}</span>
                      <button
                        type="button"
                        className={settings.focus === "auto" ? "pro-cam-chip is-active" : "pro-cam-chip"}
                        aria-pressed={settings.focus === "auto"}
                        aria-label="Focus auto"
                        onClick={() => change({ focus: "auto" })}
                      >
                        Auto
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            {lens.nearestFocus > 0 && (
              <p className="small muted pro-cam-note">Sharp from {formatFocusDistance(lens.nearestFocus)}</p>
            )}
            {typeof settings.focus === "object" && (
              <p className="small muted pro-cam-note">Tap the picture to pick a focus point.</p>
            )}
          </Group>
        )}

        {(lens.whiteBalance.length > 0 || lens.kelvin) && (
          <Group title="White balance">
            <div className="pro-cam-field">
              <div className="pro-cam-field-head">
                <span className="pro-cam-field-label">White balance</span>
                <span className="pro-cam-field-value">{whiteBalanceLabel(settings.whiteBalance)}</span>
                <button
                  type="button"
                  className={settings.whiteBalance === "auto" ? "pro-cam-chip is-active" : "pro-cam-chip"}
                  aria-pressed={settings.whiteBalance === "auto"}
                  aria-label="White balance auto"
                  onClick={() => change({ whiteBalance: "auto" })}
                >
                  Auto
                </button>
              </div>
            </div>
            {wbPresets.length > 0 && (
              <SelectRow
                label="Preset"
                value={typeof settings.whiteBalance === "number" ? "kelvin" : settings.whiteBalance}
                onChange={(value) => {
                  const next = wbPresets.find((entry) => entry === value);
                  if (next !== undefined) change({ whiteBalance: next });
                }}
              >
                {wbPresets.map((preset) => (
                  <option key={preset} value={preset}>
                    {whiteBalanceLabel(preset)}
                  </option>
                ))}
                {typeof settings.whiteBalance === "number" && (
                  <option value="kelvin">{whiteBalanceLabel(settings.whiteBalance)}</option>
                )}
              </SelectRow>
            )}
            {lens.kelvin && (
              <SliderControl
                id={`${prefix}-kelvin`}
                label="Kelvin"
                valueText={whiteBalanceLabel(settings.whiteBalance)}
                ariaValueText={`${kelvinValue} K`}
                min={2_000}
                max={10_000}
                step={100}
                value={kelvinValue}
                onChange={(value) => change({ whiteBalance: Math.round(value) })}
              />
            )}
          </Group>
        )}

        {lens.zoom[1] > lens.zoom[0] && (
          <Group title="Zoom">
            <SliderControl
              id={`${prefix}-zoom`}
              label="Zoom"
              valueText={formatZoom(settings.zoom)}
              min={lens.zoom[0]}
              max={lens.zoom[1]}
              step={0.1}
              value={settings.zoom}
              onChange={(value) => change({ zoom: Number(value.toFixed(2)) })}
            />
          </Group>
        )}

        {(lens.torchLevels > 0 || stabilizationShown || processingShown) && (
          <Group title="Light and processing">
            {lens.torchLevels === 1 && (
              <CheckRow
                label="Light"
                checked={settings.torch > 0}
                onChange={(checked) => change({ torch: checked ? 1 : 0 })}
              />
            )}
            {lens.torchLevels > 1 && (
              <SliderControl
                id={`${prefix}-torch`}
                label="Light"
                valueText={settings.torch === 0 ? "Off" : `Level ${settings.torch}`}
                min={0}
                max={lens.torchLevels}
                step={1}
                value={Math.min(settings.torch, lens.torchLevels)}
                onChange={(value) => change({ torch: Math.round(value) })}
              />
            )}
            {stabilizationShown && (
              <SelectRow
                label="Stabilisation"
                value={settings.stabilization}
                onChange={(value) => {
                  const next = stabilizationChoices.find((entry) => entry === value);
                  if (next !== undefined) change({ stabilization: next });
                }}
              >
                {stabilizationChoices.map((mode) => (
                  <option key={mode} value={mode}>
                    {stabilizationLabel(mode)}
                  </option>
                ))}
              </SelectRow>
            )}
            {processingShown && (
              <>
                <SelectRow
                  label="Noise reduction"
                  value={settings.noiseReduction}
                  onChange={(value) => {
                    const next = noiseOptions.find((entry) => entry === value);
                    if (next !== undefined) change({ noiseReduction: next });
                  }}
                >
                  {noiseOptions.map((mode) => (
                    <option key={mode} value={mode}>
                      {processingLabel(mode)}
                    </option>
                  ))}
                </SelectRow>
                <SelectRow
                  label="Sharpening"
                  value={settings.sharpening}
                  onChange={(value) => {
                    const next = sharpeningOptions.find((entry) => entry === value);
                    if (next !== undefined) change({ sharpening: next });
                  }}
                >
                  {sharpeningOptions.map((mode) => (
                    <option key={mode} value={mode}>
                      {processingLabel(mode)}
                    </option>
                  ))}
                </SelectRow>
              </>
            )}
          </Group>
        )}

        <Group title="Locks">
          <CheckRow
            label="Lock exposure"
            checked={settings.lockExposure}
            onChange={(checked) => change({ lockExposure: checked })}
          />
          <CheckRow
            label="Lock white balance"
            checked={settings.lockWhiteBalance}
            onChange={(checked) => change({ lockWhiteBalance: checked })}
          />
        </Group>

        <Group title="Video">
          {videos.length > 1 && (
            <SelectRow
              label="Size"
              value={`${settings.width}x${settings.height}`}
              onChange={(value) => {
                const next = videos.find((entry) => `${entry.width}x${entry.height}` === value);
                if (next !== undefined) {
                  change({
                    width: next.width,
                    height: next.height,
                    fps: Math.min(settings.fps, Math.floor(next.maxFps)),
                  });
                }
              }}
            >
              {videos.map((entry) => (
                <option key={`${entry.width}x${entry.height}`} value={`${entry.width}x${entry.height}`}>
                  {formatResolution(entry.width, entry.height)}
                </option>
              ))}
            </SelectRow>
          )}
          {fpsOptions.length > 1 && (
            <SelectRow
              label="Frame rate"
              value={String(settings.fps)}
              onChange={(value) => {
                const next = Number(value);
                if (Number.isInteger(next) && next >= 1) change({ fps: next });
              }}
            >
              {fpsOptions.map((fps) => (
                <option key={fps} value={String(fps)}>
                  {fps} fps
                </option>
              ))}
            </SelectRow>
          )}
          <SelectRow
            label="Bitrate"
            value={String(settings.bitRate)}
            onChange={(value) => {
              const next = Number(value);
              if (Number.isInteger(next) && next > 0) change({ bitRate: next });
            }}
          >
            {bitrates.map((bitrate) => (
              <option key={bitrate} value={String(bitrate)}>
                {formatBitrateValue(bitrate)}
              </option>
            ))}
          </SelectRow>
        </Group>

        <Group title="Photo">
          {photoFormats.length > 1 && (
            <SelectRow
              label="Photo format"
              value={controller.photoOptions.format}
              onChange={(value) => {
                const next = photoFormats.find((entry) => entry.value === value);
                if (next !== undefined) controller.setPhotoOption({ format: next.value });
              }}
            >
              {photoFormats.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectRow>
          )}
          <SliderControl
            id={`${prefix}-burst`}
            label="Burst"
            valueText={formatBurst(controller.photoOptions.burst)}
            min={1}
            max={10}
            step={1}
            value={controller.photoOptions.burst}
            disabled={controller.photoOptions.bracket}
            onChange={(value) => controller.setPhotoOption({ burst: Math.round(value) })}
          />
          <CheckRow
            label="Bracket (3 photos)"
            checked={controller.photoOptions.bracket}
            onChange={(checked) => controller.setPhotoOption({ bracket: checked })}
          />
          <SelectRow
            label="Self-timer"
            value={String(controller.photoOptions.selfTimer)}
            onChange={(value) => {
              const next = SELF_TIMER_OPTIONS.find((option) => String(option.value) === value);
              if (next !== undefined) controller.setPhotoOption({ selfTimer: next.value });
            }}
          >
            {SELF_TIMER_OPTIONS.map((option) => (
              <option key={option.value} value={String(option.value)}>
                {option.label}
              </option>
            ))}
          </SelectRow>
        </Group>

        <Group title="View">
          <CheckRow label="Grid (thirds)" checked={controller.showGrid} onChange={controller.setShowGrid} />
          <CheckRow label="Histogram" checked={controller.showHistogram} onChange={controller.setShowHistogram} />
        </Group>
      </div>
    </aside>
  );
}
