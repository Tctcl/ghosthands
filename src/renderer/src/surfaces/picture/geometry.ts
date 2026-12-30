/** The size of a picture, or of the area a panel gives it, in pixels. */
export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** A rectangle inside its containing area. */
export interface PictureRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The largest rectangle of the picture's shape that fits in the area, centred. Empty space stays around it when the
 * panel and the picture have different shapes.
 */
export function fitPicture(area: PictureSize, picture: PictureSize): PictureRect {
  if (area.width <= 0 || area.height <= 0 || picture.width <= 0 || picture.height <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const scale = Math.min(area.width / picture.width, area.height / picture.height);
  const width = picture.width * scale;
  const height = picture.height * scale;
  return { left: (area.width - width) / 2, top: (area.height - height) / 2, width, height };
}
