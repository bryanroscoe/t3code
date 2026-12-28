import {
  chooseProjectBucket,
  type SavedProjectBuckets,
  startProjectBucketSync,
} from "@t3tools/client-runtime/state/project-buckets";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../connection/catalog";
import { appAtomRegistry } from "./atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "./preferences";
import { serverEnvironment } from "./server";

const NONE_SAVED: SavedProjectBuckets = {};

export const savedProjectBucketsAtom = Atom.make((get) => {
  const preferences = get(mobilePreferencesAtom);
  return AsyncResult.isSuccess(preferences)
    ? (preferences.value.projectBuckets ?? NONE_SAVED)
    : NONE_SAVED;
}).pipe(Atom.withLabel("mobile-saved-project-buckets"));

/** Files a project's checkouts under `name`, or under no bucket, here and on their computers. */
export function setProjectBucket(
  checkouts: ReadonlyArray<EnvironmentProject>,
  name: string | null,
): void {
  const choice = chooseProjectBucket(checkouts, name);
  void runAtomCommand(appAtomRegistry, saveMobilePreferences, {
    transform: (current) => ({ projectBuckets: { ...current.projectBuckets, ...choice } }),
  });
}

export function installProjectBucketSync(): () => void {
  return startProjectBucketSync({
    registry: appAtomRegistry,
    savedBucketsAtom: savedProjectBucketsAtom,
    catalogValueAtom: environmentCatalog.catalogValueAtom,
    connectionStateAtom: environmentCatalog.stateAtom,
    settingsValueAtom: serverEnvironment.settingsValueAtom,
    send: (environmentId, patch) =>
      void runAtomCommand(
        appAtomRegistry,
        serverEnvironment.updateSettings,
        { environmentId, input: { patch } },
        { reportFailure: false },
      ),
  });
}
