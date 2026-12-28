import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it, vi } from "vite-plus/test";

import type { SupervisorConnectionState } from "../connection/model.ts";
import {
  chooseProjectBucket,
  planProjectBucketSync,
  projectBucketScopeKey,
  type SavedProjectBuckets,
  startProjectBucketSync,
  toggleProjectScopeKey,
} from "./projectBuckets.ts";
import type { EnvironmentCatalogState } from "./connections.ts";
import { projectKey } from "./entities.ts";

const laptop = EnvironmentId.make("laptop");
const app = ProjectId.make("app");
const site = ProjectId.make("site");
const laptopApp = projectKey({ environmentId: laptop, projectId: app });
const laptopSite = projectKey({ environmentId: laptop, projectId: site });
const desktopApp = projectKey({ environmentId: EnvironmentId.make("desktop"), projectId: app });

const settingsWith = (
  buckets: Record<string, { readonly name: string | null; readonly setAt: string }>,
): ServerSettings => ({
  ...DEFAULT_SERVER_SETTINGS,
  projectSettingsOverrides: Object.fromEntries(
    Object.entries(buckets).map(([id, projectBucket]) => [
      ProjectId.make(id),
      { workingShelfEnabled: true, projectBucket },
    ]),
  ),
});

describe("planProjectBucketSync", () => {
  it("merges choices made apart project by project, the later one winning", () => {
    const saved: SavedProjectBuckets = {
      [laptopApp]: { name: "Work", setAt: "2026-01-02T00:00:00.000Z" },
      [laptopSite]: { name: "Work", setAt: "2026-01-02T00:00:00.000Z" },
      [desktopApp]: { name: "Side", setAt: "2026-01-09T00:00:00.000Z" },
    };
    const patch = planProjectBucketSync(
      laptop,
      saved,
      settingsWith({
        app: { name: "Side", setAt: "2026-01-03T00:00:00.000Z" },
        site: { name: null, setAt: "2026-01-01T00:00:00.000Z" },
      }),
    );
    expect(patch).toEqual({
      projectSettingsOverrides: {
        // The project's other settings stay: the server replaces a project's whole entry.
        [site]: { workingShelfEnabled: true, projectBucket: saved[laptopSite] },
      },
    });
  });
});

it("beats the choice it replaces when this device's clock runs behind", () => {
  const later = "2999-01-01T00:00:00.000Z";
  const choice = chooseProjectBucket(
    [{ environmentId: laptop, id: app, bucketAssignment: { name: "Side", setAt: later } }],
    "Work",
  );
  expect(
    planProjectBucketSync(laptop, choice, settingsWith({ app: { name: "Side", setAt: later } })),
  ).toEqual({
    projectSettingsOverrides: {
      [app]: { workingShelfEnabled: true, projectBucket: choice[laptopApp] },
    },
  });
});

it("delivers a saved choice when its computer returns, once per connection if it is dropped", () => {
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const connectionAtom = Atom.make<AsyncResult.AsyncResult<SupervisorConnectionState, unknown>>(
    AsyncResult.initial(),
  );
  const settingsAtom = Atom.make<ServerSettings | null>(settingsWith({}));
  const connect = (generation: number) =>
    registry.set(
      connectionAtom,
      AsyncResult.success({ phase: "connected", generation } as SupervisorConnectionState),
    );
  const send = vi.fn();
  const stop = startProjectBucketSync({
    registry,
    savedBucketsAtom: Atom.make<SavedProjectBuckets>({
      [laptopApp]: { name: "Work", setAt: "2026-01-02T00:00:00.000Z" },
    }),
    catalogValueAtom: Atom.make({
      isReady: true,
      entries: new Map([[laptop, { enabled: true }]]),
    } as unknown as EnvironmentCatalogState),
    connectionStateAtom: () => connectionAtom,
    settingsValueAtom: () => settingsAtom,
    send,
  });
  using _stop = { [Symbol.dispose]: stop };
  expect(send).not.toHaveBeenCalled();

  connect(1);
  expect(send).toHaveBeenCalledTimes(1);
  // A server from before buckets answers with settings that still lack it.
  registry.set(settingsAtom, settingsWith({}));
  expect(send).toHaveBeenCalledTimes(1);
  connect(2);
  expect(send).toHaveBeenCalledTimes(2);

  registry.set(
    settingsAtom,
    settingsWith({ app: { name: "Work", setAt: "2026-01-02T00:00:00.000Z" } }),
  );
  connect(3);
  expect(send).toHaveBeenCalledTimes(2);
});

it("keeps the rest of a selected bucket when one of its projects is taken out", () => {
  const work = projectBucketScopeKey("Work");
  const groups = ["app", "site", "docs"].map((key) => ({ key, bucket: "work", archived: false }));
  expect(toggleProjectScopeKey({ groups, keys: ["other", work], key: "app" })).toEqual([
    "other",
    "site",
    "docs",
  ]);
  expect(toggleProjectScopeKey({ groups, keys: ["other", "app"], key: work })).toEqual([
    "other",
    work,
  ]);
});
