export type ScreenDisk = { x: number; y: number; r: number };

/**
 * One pointer click intersects every mesh on the ray. Selection rings are
 * wider than the sphere and invisible until selected, so nearby entities
 * are hit together. Prefer the visible disk under the pointer.
 */
export const pickClickedNode = (
  hits: readonly string[],
  disks: ReadonlyMap<string, ScreenDisk>,
  px: number,
  py: number,
): string | undefined => {
  if (hits.length === 0) return;
  let insideId: string | undefined;
  let insideDist = Infinity;
  for (const [id, disk] of disks) {
    const dist = Math.hypot(disk.x - px, disk.y - py);
    if (dist <= disk.r && dist < insideDist) {
      insideDist = dist;
      insideId = id;
    }
  }
  if (insideId) return insideId;

  let nearId = hits[0];
  let nearDist = Infinity;
  let projected = false;
  for (const id of hits) {
    const disk = disks.get(id);
    if (!disk) continue;
    projected = true;
    const dist = Math.hypot(disk.x - px, disk.y - py);
    if (dist < nearDist) {
      nearDist = dist;
      nearId = id;
    }
  }
  return projected ? nearId : hits[0];
};
