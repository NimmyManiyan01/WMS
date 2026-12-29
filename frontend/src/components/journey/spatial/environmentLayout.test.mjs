import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECKPOINT_ID_ORDER } from "../data/checkpointConfiguration.ts";
import { ENVIRONMENT_REGISTRY } from "../data/environmentRegistry.ts";
import {
  ENVIRONMENT_LAYOUTS,
  getCameraAnchor,
  getEnvironmentLayout,
  validateEnvironmentLayout,
} from "./environmentLayout.ts";

test("layout resolves exactly eleven registry environments and all 22 checkpoint memberships", () => {
  assert.deepEqual(ENVIRONMENT_LAYOUTS.map(({ id }) => id), ENVIRONMENT_REGISTRY.map(({ id }) => id));
  assert.equal(ENVIRONMENT_LAYOUTS.length, 11);
  assert.deepEqual(ENVIRONMENT_LAYOUTS.flatMap(({ checkpointIds }) => checkpointIds).sort(), [...CHECKPOINT_ID_ORDER].sort());
  assert.deepEqual(validateEnvironmentLayout(), []);
});

test("every checkpoint resolves to one stable environment and a finite camera anchor", () => {
  for (const checkpointId of CHECKPOINT_ID_ORDER) {
    const owner = ENVIRONMENT_LAYOUTS.find(({ checkpointIds }) => checkpointIds.includes(checkpointId));
    const anchor = getCameraAnchor(checkpointId);
    assert.ok(owner);
    assert.equal(getEnvironmentLayout(owner.id), owner);
    assert.ok(anchor);
    assert.equal(anchor.checkpointId, checkpointId);
    assert.ok([...anchor.position, ...anchor.target].every(Number.isFinite));
  }
  for (const environment of ENVIRONMENT_LAYOUTS) {
    assert.deepEqual(environment.cameraAnchors.map(({ checkpointId }) => checkpointId), environment.checkpointIds);
    assert.ok(environment.dimensions.every((dimension) => Number.isFinite(dimension) && dimension > 0));
    assert.ok(environment.entrances.length > 0 && environment.exits.length > 0);
  }
});

test("raw-material storage and finished-goods storage remain distinct", () => {
  const raw = getEnvironmentLayout("E04");
  const finished = getEnvironmentLayout("E09");
  assert.equal(raw?.kind, "raw-storage");
  assert.equal(finished?.kind, "finished-storage");
  assert.notDeepEqual(raw?.center, finished?.center);
  assert.notDeepEqual(raw?.bounds, finished?.bounds);
});

test("layout validation catches missing memberships, non-positive dimensions, and overlapping footprints", () => {
  const missingCheckpoint = structuredClone(ENVIRONMENT_LAYOUTS);
  missingCheckpoint[0].checkpointIds = [];
  assert.ok(validateEnvironmentLayout(missingCheckpoint).some((error) => error.includes("22 unique checkpoint memberships")));

  const wrongMembership = structuredClone(ENVIRONMENT_LAYOUTS);
  wrongMembership[0].checkpointIds[0] = "CP03";
  assert.ok(validateEnvironmentLayout(wrongMembership).some((error) => error.includes("differs from the environment registry")));

  const invalidDimension = structuredClone(ENVIRONMENT_LAYOUTS);
  invalidDimension[0].dimensions[0] = 0;
  assert.ok(validateEnvironmentLayout(invalidDimension).some((error) => error.includes("positive dimensions")));

  const overlap = structuredClone(ENVIRONMENT_LAYOUTS);
  overlap[1].center = overlap[0].center;
  overlap[1].bounds = overlap[0].bounds;
  assert.ok(validateEnvironmentLayout(overlap).some((error) => error.includes("overlapping footprints")));
});
