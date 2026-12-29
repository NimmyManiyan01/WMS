import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CHECKPOINT_ID_ORDER,
  JOURNEY_CHECKPOINTS,
  TOTAL_PROPOSED_DURATION_SECONDS,
  getCheckpointAtProgress,
  getCheckpointById,
  getCheckpointsByEnvironment,
  getLocalCheckpointProgress,
  getNextCheckpoint,
  getPreviousCheckpoint,
  resolveCheckpointNavigationAnchor,
  validateCheckpointConfiguration,
} from "./checkpointConfiguration.ts";
import { ENVIRONMENT_IDS, ENVIRONMENT_REGISTRY } from "./environmentRegistry.ts";
import { JOURNEY_STAGES } from "./journeyStages.ts";

const routeTreePath = new URL("../../../routeTree.gen.ts", import.meta.url);
const routeTreeSource = readFileSync(routeTreePath, "utf8");
const validRoutes = new Set(
  [...routeTreeSource.matchAll(/(?:id|path):\s*'([^']+)'/g)].map((match) => match[1]),
);

test("defines the exact 22 checkpoint IDs and preserves the legacy seven-stage runtime", () => {
  assert.equal(JOURNEY_CHECKPOINTS.length, 22);
  assert.deepEqual(JOURNEY_CHECKPOINTS.map(({ id }) => id), CHECKPOINT_ID_ORDER);
  assert.equal(JOURNEY_STAGES.length, 7);
  assert.deepEqual(JOURNEY_STAGES.map(({ number }) => number), ["01", "02", "03", "04", "05", "06", "07"]);
});

test("defines exactly the locked eleven environments and checkpoint memberships", () => {
  assert.equal(ENVIRONMENT_REGISTRY.length, 11);
  assert.deepEqual(ENVIRONMENT_IDS, ["E01", "E02", "E03", "E04", "E05", "E06", "E07", "E08", "E09", "E10", "E11"]);
  for (const environment of ENVIRONMENT_REGISTRY) {
    assert.deepEqual(
      getCheckpointsByEnvironment(environment.id).map(({ id }) => id),
      environment.checkpointIds,
    );
  }
});

test("has unique IDs, valid environment references, positive durations and contiguous progress", () => {
  assert.deepEqual(validateCheckpointConfiguration(JOURNEY_CHECKPOINTS, ENVIRONMENT_IDS, validRoutes), []);
  assert.equal(TOTAL_PROPOSED_DURATION_SECONDS, 219);
  assert.equal(JOURNEY_CHECKPOINTS[0].progressInterval.start, 0);
  assert.equal(JOURNEY_CHECKPOINTS.at(-1).progressInterval.end, 1);
  for (const checkpoint of JOURNEY_CHECKPOINTS) {
    const interval = checkpoint.progressInterval.end - checkpoint.progressInterval.start;
    assert.ok(Math.abs(interval - checkpoint.proposedAnimationDurationSeconds / TOTAL_PROPOSED_DURATION_SECONDS) < 1e-12);
  }
  for (let index = 0; index < JOURNEY_CHECKPOINTS.length - 1; index += 1) {
    assert.equal(JOURNEY_CHECKPOINTS[index].progressInterval.end, JOURNEY_CHECKPOINTS[index + 1].progressInterval.start);
  }
});

test("validator reports duplicate IDs, invalid environments, bad weights, gaps, overlaps, and unknown routes", () => {
  const duplicateId = structuredClone(JOURNEY_CHECKPOINTS);
  duplicateId[1].id = duplicateId[0].id;
  assert.ok(validateCheckpointConfiguration(duplicateId).some((error) => error.includes("unique")));

  const invalidEnvironment = structuredClone(JOURNEY_CHECKPOINTS);
  invalidEnvironment[0].environmentId = "E99";
  assert.ok(validateCheckpointConfiguration(invalidEnvironment).some((error) => error.includes("unknown environment")));

  const invalidDuration = structuredClone(JOURNEY_CHECKPOINTS);
  invalidDuration[0].proposedAnimationDurationSeconds = 0;
  assert.ok(validateCheckpointConfiguration(invalidDuration).some((error) => error.includes("duration")));

  const gap = structuredClone(JOURNEY_CHECKPOINTS);
  gap[1].progressInterval.start += 0.001;
  assert.ok(validateCheckpointConfiguration(gap).some((error) => error.includes("gap or overlap")));

  const overlap = structuredClone(JOURNEY_CHECKPOINTS);
  overlap[1].progressInterval.start -= 0.001;
  assert.ok(validateCheckpointConfiguration(overlap).some((error) => error.includes("gap or overlap")));

  const wrongWeight = structuredClone(JOURNEY_CHECKPOINTS);
  wrongWeight[0].progressInterval.end += 0.001;
  wrongWeight[1].progressInterval.start += 0.001;
  assert.ok(validateCheckpointConfiguration(wrongWeight).some((error) => error.includes("normalized duration weight")));

  assert.ok(validateCheckpointConfiguration(JOURNEY_CHECKPOINTS, ENVIRONMENT_IDS.slice(0, 10)).length > 0);
  assert.ok(validateCheckpointConfiguration(JOURNEY_CHECKPOINTS, ENVIRONMENT_IDS, new Set()).some((error) => error.includes("unknown application route")));
});

test("validates verified route references against the generated application route tree", () => {
  for (const checkpoint of JOURNEY_CHECKPOINTS) {
    for (const route of checkpoint.applicationRoutes) assert.ok(validRoutes.has(route), `${checkpoint.id}: ${route}`);
  }
});

test("uses deterministic half-open progress boundaries and clamps finite out-of-range values", () => {
  assert.equal(getCheckpointAtProgress(0).id, "CP01");
  assert.equal(getCheckpointAtProgress(-2).id, "CP01");
  assert.equal(getCheckpointAtProgress(2).id, "CP22");
  assert.equal(getCheckpointAtProgress(1).id, "CP22");
  for (let index = 0; index < JOURNEY_CHECKPOINTS.length - 1; index += 1) {
    const boundary = JOURNEY_CHECKPOINTS[index].progressInterval.end;
    assert.equal(getCheckpointAtProgress(boundary).id, CHECKPOINT_ID_ORDER[index + 1]);
  }
  assert.throws(() => getCheckpointAtProgress(Number.NaN), RangeError);
  assert.throws(() => getCheckpointAtProgress(Number.POSITIVE_INFINITY), RangeError);
});

test("calculates local progress and navigation anchors within their checkpoint intervals", () => {
  for (const checkpoint of JOURNEY_CHECKPOINTS) {
    const { start, end } = checkpoint.progressInterval;
    assert.equal(getLocalCheckpointProgress(checkpoint.id, start), 0);
    assert.equal(getLocalCheckpointProgress(checkpoint.id, end), 1);
    const anchor = resolveCheckpointNavigationAnchor(checkpoint.id);
    assert.ok(anchor.normalizedProgress >= start && anchor.normalizedProgress < end);
    assert.equal(getCheckpointAtProgress(anchor.normalizedProgress).id, checkpoint.id);
    assert.equal(anchor.cameraAnchorRef, checkpoint.cameraAnchorRef);
  }
});

test("returns correct ID lookup and previous/next checkpoint boundaries", () => {
  assert.equal(getCheckpointById("CP14")?.processTitle, "Goods receipt posting");
  assert.equal(getPreviousCheckpoint("CP01"), null);
  assert.equal(getNextCheckpoint("CP22"), null);
  for (let index = 0; index < CHECKPOINT_ID_ORDER.length; index += 1) {
    assert.equal(getPreviousCheckpoint(CHECKPOINT_ID_ORDER[index])?.id ?? null, CHECKPOINT_ID_ORDER[index - 1] ?? null);
    assert.equal(getNextCheckpoint(CHECKPOINT_ID_ORDER[index])?.id ?? null, CHECKPOINT_ID_ORDER[index + 1] ?? null);
  }
});

test("maps the same normalized samples identically during forward and reverse traversal", () => {
  const samples = [0, ...JOURNEY_CHECKPOINTS.map(({ progressInterval }) => progressInterval.end)];
  const forward = samples.map((progress) => {
    const checkpoint = getCheckpointAtProgress(progress);
    return [checkpoint.id, getLocalCheckpointProgress(checkpoint.id, progress)];
  });
  const reverse = [...samples].reverse().map((progress) => {
    const checkpoint = getCheckpointAtProgress(progress);
    return [checkpoint.id, getLocalCheckpointProgress(checkpoint.id, progress)];
  });
  assert.deepEqual(reverse, [...forward].reverse());
});
