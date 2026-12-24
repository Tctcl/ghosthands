'use client';
import { useEffect, useRef, useState } from 'react';
import type { Language } from '@/lib/language';

/** The ghost on camera. A drawing, not a recording: only OBS has been tried so far. */
export function WebcamVideo({ language = 'en' }: { language?: Language }) {
  if (language === 'de') return <DemoVideo language="de" name="webcam" label="Gezeichnete Animation: der Geist vor der Kamera, erst im Sprachchat, dann im Streaming-Studio, in einer Besprechung und in einem Browser-Anruf" caption="Animation, keine Aufnahme. Bisher getestet: OBS unter Windows 11." />;
  return <DemoVideo name="webcam" label="Drawn animation: the ghost on camera while a voice chat turns into a streaming studio, a meeting and a browser call" caption="Animation, not a recording. Tested so far: OBS on Windows 11." />;
}

/** A silent, looping clip from ../ghosthands-marketing/media. Plays only while visible, never with reduced motion. */
export function DemoVideo({ name, label, caption, language = 'en' }: { name: string; label: string; caption?: string; language?: Language }) {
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
        <button type="button" onClick={toggle}>{playing ? 'Pause' : language === 'de' ? 'Abspielen' : 'Play'}</button>
      </div>
      <figcaption className="fine">{caption ?? (language === 'de' ? 'Echte Aufnahme der App. Das Handy ist ein Android-Emulator.' : 'Real recording of the app. The phone is an Android emulator.')}</figcaption>
    </figure>
  );
}
