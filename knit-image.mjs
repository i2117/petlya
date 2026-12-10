const rotations = [
  [1, 0, 0, 1],
  [0, 1, -1, 0],
  [-1, 0, 0, -1],
  [0, -1, 1, 0],
];

export function orientedImageSize(image, turns = 0) {
  const { naturalWidth, naturalHeight } = image;
  return turns % 2
    ? { width: naturalHeight, height: naturalWidth }
    : { width: naturalWidth, height: naturalHeight };
}

export function drawOrientedImage(ctx, image, turns = 0, region, width = ctx.canvas.width, height = ctx.canvas.height) {
  const size = orientedImageSize(image, turns);
  const { x = 0, y = 0, width: sourceWidth, height: sourceHeight } = region ?? size;
  if (!turns) {
    ctx.drawImage(image, x, y, sourceWidth, sourceHeight, 0, 0, width, height);
    return;
  }
  // The crop is in display coordinates. Compose the rotation into the small
  // analysis or export canvas without creating a full-size rotated bitmap.
  ctx.save();
  ctx.scale(width / sourceWidth, height / sourceHeight);
  ctx.translate(-x, -y);
  ctx.transform(...rotations[turns], turns === 1 || turns === 2 ? size.width : 0, turns >= 2 ? size.height : 0);
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}
