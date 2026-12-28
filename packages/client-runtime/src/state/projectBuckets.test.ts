import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";

import type { SupervisorConnectionState } from "../connection/model.ts";
import type { EnvironmentProject } from "./models.ts";
import {
  chooseProjectBucket,
  projectBucketScopeKey,
  startProjectBucketSync,
  toggleProjectScopeKey,
} from "./projectBuckets.ts";

const laptop = EnvironmentId.make("laptop");
const app = ProjectId.make("app");
const work = { name: "Work", setAt: "2026-01-02T00:00:00.000Z" };

it("beats the choice it replaces when this device's clock runs behind", () => {
  const side = { name: "Side", setAt: "2999-01-01T00:00:00.000Z" };
  const checkouts = [{ environmentId: laptop, id: app, bucketAssignment: side }];
  const [choice] = Object.values(chooseProjectBucket(checkouts, "Work"));
  expect(choice!.setAt > side.setAt).toBe(true);
  // Picking the bucket it is in is no change, so it cannot beat one made elsewhere.
  expect(chooseProjectBucket(checkouts, "Side")).toEqual({});
  // A copy cloned since has no bucket yet, so picking it again files that one too.
  const cloned = { environmentId: EnvironmentId.make("desktop"), id: app };
  expect(Object.keys(chooseProjectBucket([...checkouts, cloned], "Side"))).toHaveLength(2);
});

it("delivers a bucket when its computer returns, once per connection if it is dropped", () => {
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const connectionAtom = Atom.make<AsyncResult.AsyncResult<SupervisorConnectionState, unknown>>(
    AsyncResult.initial(),
  );
  const settingsAtom = Atom.make<ServerSettings | null>(DEFAULT_SERVER_SETTINGS);
  const connect = (generation: number) =>
    registry.set(
      connectionAtom,
      AsyncResult.success({ phase: "connected", generation } as SupervisorConnectionState),
    );
  const send = vi.fn();
  const stop = startProjectBucketSync({
    registry,
    projectsAtom: Atom.make([
      { environmentId: laptop, id: app, bucketAssignment: work } as EnvironmentProject,
    ]),
    connectionStateAtom: () => connectionAtom,
    settingsValueAtom: () => settingsAtom,
    send,
  });
  using _stop = { [Symbol.dispose]: stop };
  expect(send).not.toHaveBeenCalled();

  connect(1);
  expect(send.mock.calls).toEqual([[laptop, { setProjectBuckets: { [app]: work } }]]);
  // A server from before buckets answers with settings that still lack it.
  registry.set(settingsAtom, { ...DEFAULT_SERVER_SETTINGS });
  expect(send).toHaveBeenCalledTimes(1);
  connect(2);
  expect(send).toHaveBeenCalledTimes(2);

  registry.set(settingsAtom, {
    ...DEFAULT_SERVER_SETTINGS,
    projectSettingsOverrides: { [app]: { projectBucket: work } },
  });
  connect(3);
  expect(send).toHaveBeenCalledTimes(2);
});

it("keeps the rest of a selected bucket when one of its projects is taken out", () => {
  const bucket = projectBucketScopeKey("Work");
  const groups = ["app", "site", "docs"].map((key) => ({ key, bucket: "work", archived: false }));
  expect(toggleProjectScopeKey({ groups, keys: ["other", bucket], key: "app" })).toEqual([
    "other",
    "site",
    "docs",
  ]);
  // Picked on its own first, then filed in the bucket: one tap still takes it out.
  expect(toggleProjectScopeKey({ groups, keys: ["app", bucket], key: "app" })).toEqual([
    "site",
    "docs",
  ]);
  expect(toggleProjectScopeKey({ groups, keys: ["other", "app"], key: bucket })).toEqual([
    "other",
    bucket,
  ]);
});
