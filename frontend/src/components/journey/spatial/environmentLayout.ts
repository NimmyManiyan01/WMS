import {
  CHECKPOINT_ID_ORDER,
  type CheckpointId,
} from "../data/checkpointConfiguration.ts";
import {
  ENVIRONMENT_REGISTRY,
  type EnvironmentId,
} from "../data/environmentRegistry.ts";

export type Vector3Tuple = readonly [number, number, number];
export type EnvironmentKind =
  | "office"
  | "assembly"
  | "receiving"
  | "raw-storage"
  | "supplier"
  | "gate"
  | "finished-storage"
  | "dispatch";

export interface EnvironmentLayout {
  readonly id: EnvironmentId;
  readonly name: string;
  readonly kind: EnvironmentKind;
  readonly center: Vector3Tuple;
  /** Footprint width (X), clear height (Y), and depth (Z), in metres. */
  readonly dimensions: Vector3Tuple;
  readonly rotationY: number;
  readonly bounds: {
    readonly min: Vector3Tuple;
    readonly max: Vector3Tuple;
  };
  readonly floorElevation: number;
  readonly entrances: readonly { readonly id: string; readonly position: Vector3Tuple; readonly width: number }[];
  readonly exits: readonly { readonly id: string; readonly position: Vector3Tuple; readonly width: number }[];
  readonly checkpointIds: readonly CheckpointId[];
  readonly cameraAnchors: readonly {
    readonly checkpointId: CheckpointId;
    readonly position: Vector3Tuple;
    readonly target: Vector3Tuple;
  }[];
  readonly reusableAssetRefs: readonly string[];
  readonly proposedNewAssets: readonly string[];
}

interface EnvironmentSeed {
  readonly id: EnvironmentId;
  readonly kind: EnvironmentKind;
  readonly center: readonly [number, number];
  readonly footprint: readonly [number, number];
  readonly height: number;
  readonly entranceSide: "north" | "south" | "west" | "east";
  readonly reusableAssetRefs: readonly string[];
  readonly proposedNewAssets: readonly string[];
}

const SEEDS: readonly EnvironmentSeed[] = [
  { id: "E01", kind: "office", center: [-25, -18], footprint: [18, 16], height: 7, entranceSide: "east", reusableAssetRefs: [], proposedNewAssets: ["procurement-office-blockout"] },
  { id: "E02", kind: "assembly", center: [-25, 24], footprint: [34, 28], height: 10, entranceSide: "east", reusableAssetRefs: ["asset:conveyor-system", "asset:pump-assembly-cell"], proposedNewAssets: ["assembly-hall-blockout"] },
  { id: "E03", kind: "receiving", center: [-25, 67], footprint: [30, 24], height: 8, entranceSide: "east", reusableAssetRefs: ["asset:loading-dock", "asset:pallet-cargo"], proposedNewAssets: ["receiving-bay-blockout"] },
  { id: "E04", kind: "raw-storage", center: [25, 67], footprint: [34, 26], height: 11, entranceSide: "west", reusableAssetRefs: ["asset:storage-rack", "asset:warehouse-forklift", "asset:pallet-cargo"], proposedNewAssets: ["raw-material-aisle-markings"] },
  { id: "E05", kind: "office", center: [-28, -50], footprint: [16, 14], height: 6, entranceSide: "east", reusableAssetRefs: [], proposedNewAssets: ["manager-office-blockout"] },
  { id: "E06", kind: "supplier", center: [80, 67], footprint: [28, 26], height: 8, entranceSide: "west", reusableAssetRefs: ["asset:logistics-truck", "asset:pallet-cargo"], proposedNewAssets: ["supplier-yard-boundary"] },
  { id: "E07", kind: "office", center: [28, -50], footprint: [16, 14], height: 6, entranceSide: "west", reusableAssetRefs: [], proposedNewAssets: ["finance-office-blockout"] },
  { id: "E08", kind: "gate", center: [0, 100], footprint: [14, 16], height: 5, entranceSide: "south", reusableAssetRefs: ["asset:gate-barrier", "asset:security-room", "asset:logistics-truck"], proposedNewAssets: ["inbound-gate-approach"] },
  { id: "E09", kind: "finished-storage", center: [25, 24], footprint: [34, 28], height: 11, entranceSide: "west", reusableAssetRefs: ["asset:storage-rack", "asset:warehouse-forklift", "asset:pallet-cargo"], proposedNewAssets: ["finished-goods-store-markings"] },
  { id: "E10", kind: "dispatch", center: [28, -18], footprint: [40, 22], height: 8, entranceSide: "west", reusableAssetRefs: ["asset:loading-dock", "asset:logistics-truck", "asset:pallet-cargo"], proposedNewAssets: ["dispatch-staging-lanes"] },
  { id: "E11", kind: "gate", center: [0, -65], footprint: [16, 12], height: 5, entranceSide: "north", reusableAssetRefs: ["asset:gate-barrier", "asset:security-room", "asset:logistics-truck"], proposedNewAssets: ["outbound-gate-approach"] },
];

const CAMERA_OFFSETS: readonly Vector3Tuple[] = [
  [14, 12, 12], [-14, 12, 12], [14, 12, -12], [-14, 12, -12],
  [0, 15, 18], [0, 15, -18], [18, 12, 0], [-18, 12, 0],
];

function makeBounds(center: Vector3Tuple, dimensions: Vector3Tuple, rotationY: number) {
  const [width, height, depth] = dimensions;
  const extentX = (Math.abs(Math.cos(rotationY)) * width + Math.abs(Math.sin(rotationY)) * depth) / 2;
  const extentZ = (Math.abs(Math.sin(rotationY)) * width + Math.abs(Math.cos(rotationY)) * depth) / 2;
  return {
    min: [center[0] - extentX, center[1], center[2] - extentZ] as const,
    max: [center[0] + extentX, center[1] + height, center[2] + extentZ] as const,
  };
}

function sidePoint(side: EnvironmentSeed["entranceSide"], center: Vector3Tuple, width: number, depth: number, offset: number): Vector3Tuple {
  if (side === "north") return [center[0] + offset, center[1], center[2] + depth / 2];
  if (side === "south") return [center[0] + offset, center[1], center[2] - depth / 2];
  if (side === "east") return [center[0] + width / 2, center[1], center[2] + offset];
  return [center[0] - width / 2, center[1], center[2] + offset];
}

const registryById = new Map(ENVIRONMENT_REGISTRY.map((environment) => [environment.id, environment]));
const seedById = new Map(SEEDS.map((seed) => [seed.id, seed]));

export const ENVIRONMENT_LAYOUTS: readonly EnvironmentLayout[] = ENVIRONMENT_REGISTRY.map((registered) => {
  const seed = seedById.get(registered.id)!;
  const [x, z] = seed.center;
  const [width, depth] = seed.footprint;
  const center = [x, 0, z] as const;
  const dimensions = [width, seed.height, depth] as const;
  const rotationY = 0;
  const checkpointIds = registered.checkpointIds as readonly CheckpointId[];
  const entrances = [{ id: `${registered.id}-main-entry`, position: sidePoint(seed.entranceSide, center, width, depth, 0), width: seed.kind === "gate" ? 7 : 5 }];
  const exits = [{ id: `${registered.id}-main-exit`, position: sidePoint(seed.entranceSide, center, width, depth, seed.kind === "gate" ? 0 : (seed.entranceSide === "east" || seed.entranceSide === "west" ? depth : width) * 0.28), width: seed.kind === "gate" ? 7 : 5 }];
  const cameraAnchors = checkpointIds.map((checkpointId, index) => {
    const offset = CAMERA_OFFSETS[CHECKPOINT_ID_ORDER.indexOf(checkpointId) % CAMERA_OFFSETS.length]!;
    const target = [x + ((index % 2) * 2 - 1) * Math.min(width * 0.18, 4), 2, z + (index % 2 === 0 ? -2 : 2)] as const;
    return { checkpointId, target, position: [target[0] + offset[0], offset[1], target[2] + offset[2]] as const };
  });
  return {
    id: registered.id,
    name: registered.name,
    kind: seed.kind,
    center,
    dimensions,
    rotationY,
    bounds: makeBounds(center, dimensions, rotationY),
    floorElevation: 0,
    entrances,
    exits,
    checkpointIds,
    cameraAnchors,
    reusableAssetRefs: seed.reusableAssetRefs,
    proposedNewAssets: seed.proposedNewAssets,
  };
});

export const SITE_BOUNDS = {
  min: [-50, -1, -90] as const,
  max: [100, 16, 125] as const,
};

export const MOVEMENT_CLEARANCES = {
  centralVehicleLaneWidth: 8,
  minimumVehicleLaneWidth: 6,
  storageForkliftAisleWidth: 4.2,
  minimumForkliftAisleWidth: 3.6,
} as const;

export function getEnvironmentLayout(id: EnvironmentId): EnvironmentLayout | undefined {
  return ENVIRONMENT_LAYOUTS.find((environment) => environment.id === id);
}

export function getCameraAnchor(checkpointId: CheckpointId) {
  return ENVIRONMENT_LAYOUTS.find((environment) => environment.checkpointIds.includes(checkpointId))
    ?.cameraAnchors.find((anchor) => anchor.checkpointId === checkpointId);
}

/** Static layout checks: membership, finite dimensions, overlaps, site bounds, and unique asset catalog refs. */
export function validateEnvironmentLayout(layouts: readonly EnvironmentLayout[] = ENVIRONMENT_LAYOUTS): string[] {
  const errors: string[] = [];
  if (layouts.length !== 11) errors.push("Expected exactly 11 environment layouts.");
  if (new Set(layouts.map(({ id }) => id)).size !== layouts.length) errors.push("Environment layout IDs must be unique.");
  const checkpointMemberships = layouts.flatMap(({ checkpointIds }) => checkpointIds);
  if (checkpointMemberships.length !== 22 || new Set(checkpointMemberships).size !== 22) errors.push("Expected 22 unique checkpoint memberships.");
  if (CHECKPOINT_ID_ORDER.some((id) => !checkpointMemberships.includes(id))) errors.push("A checkpoint has no environment membership.");
  const assetOwners = new Map<string, string>();
  const proposedAssetOwners = new Map<string, string>();
  layouts.forEach((environment) => {
    const registered = registryById.get(environment.id);
    if (!registered || registered.checkpointIds.join(",") !== environment.checkpointIds.join(",")) {
      errors.push(`${environment.id} checkpoint membership differs from the environment registry.`);
    }
    const [width, height, depth] = environment.dimensions;
    if (![...environment.center, ...environment.dimensions].every(Number.isFinite) || width <= 0 || height <= 0 || depth <= 0) {
      errors.push(`${environment.id} must have finite coordinates and positive dimensions.`);
    }
    if (environment.bounds.min.some((value, index) => value < SITE_BOUNDS.min[index]! - 1e-6) || environment.bounds.max.some((value, index) => value > SITE_BOUNDS.max[index]! + 1e-6)) {
      errors.push(`${environment.id} is outside the site bounds.`);
    }
    if (environment.cameraAnchors.length !== environment.checkpointIds.length || environment.checkpointIds.some((id) => !environment.cameraAnchors.some((anchor) => anchor.checkpointId === id))) {
      errors.push(`${environment.id} has an unresolved checkpoint camera anchor.`);
    }
    if (environment.cameraAnchors.some(({ position, target }) => ![...position, ...target].every(Number.isFinite))) {
      errors.push(`${environment.id} has a non-finite camera anchor.`);
    }
    for (const ref of environment.reusableAssetRefs) {
      const owner = assetOwners.get(ref);
      if (owner && owner === environment.id) errors.push(`${environment.id} repeats asset reference ${ref}.`);
      assetOwners.set(ref, environment.id);
    }
    for (const proposedAsset of environment.proposedNewAssets) {
      const owner = proposedAssetOwners.get(proposedAsset);
      if (owner) errors.push(`${proposedAsset} is proposed more than once (${owner}, ${environment.id}).`);
      proposedAssetOwners.set(proposedAsset, environment.id);
    }
  });
  if (MOVEMENT_CLEARANCES.centralVehicleLaneWidth < MOVEMENT_CLEARANCES.minimumVehicleLaneWidth) errors.push("The vehicle lane is narrower than its required clearance.");
  if (MOVEMENT_CLEARANCES.storageForkliftAisleWidth < MOVEMENT_CLEARANCES.minimumForkliftAisleWidth) errors.push("The storage forklift aisle is narrower than its required clearance.");
  for (let first = 0; first < layouts.length; first += 1) {
    const a = layouts[first]!;
    for (let second = first + 1; second < layouts.length; second += 1) {
      const b = layouts[second]!;
      const overlapX = a.bounds.min[0] < b.bounds.max[0] && a.bounds.max[0] > b.bounds.min[0];
      const overlapZ = a.bounds.min[2] < b.bounds.max[2] && a.bounds.max[2] > b.bounds.min[2];
      if (overlapX && overlapZ) errors.push(`${a.id} and ${b.id} have overlapping footprints.`);
    }
  }
  for (const seed of SEEDS) if (!registryById.has(seed.id)) errors.push(`${seed.id} is missing from the environment registry.`);
  return errors;
}
