import { useCallback, useEffect, useRef, useState } from "react";
import type { Recording } from "../../../shared/flows/recording.js";
import { activeEventIndexAt, playbackTimeAt, stepEventIndex } from "../../../shared/flows/viewer.js";

export interface PlaybackController {
  readonly eventIndex: number;
  readonly playTime: number;
  readonly playing: boolean;
  readonly speed: number;
  readonly setSpeed: (speed: number) => void;
  readonly selectEvent: (index: number) => void;
  readonly scrubToTime: (timeMs: number) => void;
  readonly togglePlay: () => void;
  readonly pause: () => void;
  readonly stepEvent: (delta: number) => void;
  readonly firstEvent: () => void;
  readonly lastEvent: () => void;
}

/** Shared playback clock and selected event for both viewer tabs. Mount one per run. */
export function useFlowPlayback(run: Recording | undefined, disabled: boolean): PlaybackController {
  const [eventIndex, setEventIndex] = useState(0);
  const [playTime, setPlayTime] = useState(run?.events[0]?.at_ms ?? 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(1);

  const runRef = useRef(run);
  const eventIndexRef = useRef(eventIndex);
  const playTimeRef = useRef(playTime);
  const speedRef = useRef(speed);
  const startTimeRef = useRef(0);
  const wallRef = useRef(0);

  useEffect(() => {
    runRef.current = run;
    eventIndexRef.current = eventIndex;
    playTimeRef.current = playTime;
    speedRef.current = speed;
  });

  const pause = useCallback(() => {
    setPlaying(false);
  }, []);

  const selectEvent = useCallback((index: number) => {
    const currentRun = runRef.current;
    if (currentRun === undefined || currentRun.events.length === 0) return;
    const next = stepEventIndex(index, 0, currentRun.events.length);
    setPlaying(false);
    eventIndexRef.current = next;
    setEventIndex(next);
    const event = currentRun.events[next];
    if (event !== undefined) {
      playTimeRef.current = event.at_ms;
      setPlayTime(event.at_ms);
    }
  }, []);

  const scrubToTime = useCallback((timeMs: number) => {
    const currentRun = runRef.current;
    if (currentRun === undefined || currentRun.events.length === 0) return;
    const total = currentRun.result.took_ms;
    const time = Math.max(0, Math.min(total, timeMs));
    setPlaying(false);
    playTimeRef.current = time;
    setPlayTime(time);
    const next = activeEventIndexAt(currentRun, time);
    eventIndexRef.current = next;
    setEventIndex(next);
  }, []);

  const togglePlay = useCallback(() => {
    if (disabled) return;
    const currentRun = runRef.current;
    if (currentRun === undefined || currentRun.events.length === 0) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    const total = currentRun.result.took_ms;
    let start = playTimeRef.current;
    if (start >= total - 0.5) {
      start = 0;
      setPlayTime(0);
      setEventIndex(0);
    }
    startTimeRef.current = start;
    wallRef.current = performance.now();
    setPlaying(true);
  }, [disabled, playing]);

  useEffect(() => {
    if (!playing) return;
    const currentRun = runRef.current;
    if (currentRun === undefined || currentRun.events.length === 0) return;
    let frame = 0;
    const tick = (now: number): void => {
      const activeRun = runRef.current;
      if (activeRun === undefined) {
        setPlaying(false);
        return;
      }
      const total = activeRun.result.took_ms;
      const time = playbackTimeAt(startTimeRef.current, now - wallRef.current, speedRef.current, total);
      setPlayTime(time);
      const nextIndex = activeEventIndexAt(activeRun, time);
      if (nextIndex !== eventIndexRef.current) {
        eventIndexRef.current = nextIndex;
        setEventIndex(nextIndex);
      }
      if (time >= total) {
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const setSpeed = useCallback((next: number) => {
    setSpeedState(next);
    if (playing) {
      startTimeRef.current = playTimeRef.current;
      wallRef.current = performance.now();
    }
  }, [playing]);

  const stepEvent = useCallback(
    (delta: number) => {
      selectEvent(eventIndexRef.current + delta);
    },
    [selectEvent],
  );

  const firstEvent = useCallback(() => selectEvent(0), [selectEvent]);
  const lastEvent = useCallback(() => {
    const currentRun = runRef.current;
    selectEvent((currentRun?.events.length ?? 1) - 1);
  }, [selectEvent]);

  return {
    eventIndex,
    playTime,
    playing,
    speed,
    setSpeed,
    selectEvent,
    scrubToTime,
    togglePlay,
    pause,
    stepEvent,
    firstEvent,
    lastEvent,
  };
}
