import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { fitPicture, type PictureSize } from "./geometry";
import "./picture.css";

const DEFAULT_PICTURE: PictureSize = { width: 1280, height: 800 };

/**
 * Decodes JPEG pictures as they arrive and draws the newest one on the canvas. Pictures can finish out of order, so
 * an older one never replaces a newer one.
 */
export function usePictureFeed(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  subscribe: (onPicture: (data: Uint8Array) => void) => () => void,
  onPicture?: (size: PictureSize) => void,
): void {
  const onPictureRef = useRef(onPicture);
  useEffect(() => {
    onPictureRef.current = onPicture;
  }, [onPicture]);

  useEffect(() => {
    let active = true;
    let last = 0;
    let drawn = 0;
    const stop = subscribe((data) => {
      last += 1;
      const mine = last;
      void createImageBitmap(new Blob([new Uint8Array(data)], { type: "image/jpeg" })).then(
        (picture) => {
          const canvas = canvasRef.current;
          if (active && canvas !== null && mine > drawn) {
            drawn = mine;
            if (canvas.width !== picture.width) canvas.width = picture.width;
            if (canvas.height !== picture.height) canvas.height = picture.height;
            canvas.getContext("2d")?.drawImage(picture, 0, 0);
            onPictureRef.current?.({ width: picture.width, height: picture.height });
          }
          picture.close();
        },
        () => undefined,
      );
    });
    return () => {
      active = false;
      stop();
    };
  }, [canvasRef, subscribe]);
}

export interface PictureStageProps {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Called when a picture event for this panel arrives. */
  readonly subscribe: (onPicture: (data: Uint8Array) => void) => () => void;
  /** The element of the picture itself, for mouse mapping and for checking that the panel is seen. */
  readonly frameRef?: RefObject<HTMLDivElement | null>;
  /** Drawn on top of the picture. */
  readonly children?: ReactNode;
  readonly onPicture?: (size: PictureSize) => void;
}

/** The shared picture of a browser page or a desktop app, fitted to the middle of the space it gets. */
export function PictureStage({ canvasRef, subscribe, frameRef, children, onPicture }: PictureStageProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<PictureSize>({ width: 0, height: 0 });
  const [picture, setPicture] = useState<PictureSize>(DEFAULT_PICTURE);

  useLayoutEffect(() => {
    const element = areaRef.current;
    if (element === null) return;
    const measure = (): void => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setArea((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  usePictureFeed(canvasRef, subscribe, (size) => {
    setPicture((previous) =>
      previous.width === size.width && previous.height === size.height ? previous : size,
    );
    onPicture?.(size);
  });

  const fitted = fitPicture(area, picture);
  return (
    <div ref={areaRef} className="picture-area">
      <div
        ref={frameRef}
        className="picture-frame"
        style={{ left: fitted.left, top: fitted.top, width: fitted.width, height: fitted.height }}
      >
        <canvas ref={canvasRef} width={DEFAULT_PICTURE.width} height={DEFAULT_PICTURE.height} />
        {children}
      </div>
    </div>
  );
}
