'use client';
import { useEffect, useRef, useState } from 'react';

/** The ghost on camera. A drawing, not a recording: only OBS has been tried so far. */
export function WebcamVideo() {
  return <DemoVideo name="webcam" label="Drawn animation: the ghost on camera while a voice chat turns into a streaming studio, a meeting and a browser call" caption="Animation, not a recording. Tested so far: OBS on Windows 11." />;
}

/** A silent, looping clip from ../ghosthands-marketing/media. Plays only while visible, never with reduced motion. */
export function DemoVideo({ name, label, caption = 'Real recording of the app. The phone is an Android emulator.' }: { name: string; label: string; caption?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stopped = useRef(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    stopped.current = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !stopped.current) element.play().catch(() => {});
      else element.pause();
    }, { threshold: 0.35 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    stopped.current = !element.paused;
    if (element.paused) element.play().catch(() => {});
    else element.pause();
  };

  return (
    <figure className="demo">
      <div className="demo__frame">
        <video ref={video} src={`/media/${name}.mp4`} poster={`/media/${name}.jpg`} width={1920} height={1080} muted loop playsInline preload="none" aria-label={label} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
        <button type="button" onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
      </div>
      <figcaption className="fine">{caption}</figcaption>
    </figure>
  );
}
