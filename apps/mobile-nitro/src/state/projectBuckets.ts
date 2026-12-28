import {
  chooseProjectBucket,
  startProjectBucketSync,
} from "@t3tools/client-runtime/state/project-buckets";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "./environments.ts";
import { preferencesAtom, readPreferences, savePreferences } from "./preferences.ts";
import { appAtomRegistry } from "./registry.ts";
import { serverEnvironment } from "./server.ts";

export const savedProjectBucketsAtom = Atom.make((get) => get(preferencesAtom).projectBuckets).pipe(
  Atom.withLabel("nitro:saved-project-buckets"),
);

/** Files a project's checkouts under `name`, or under no bucket, here and on their computers. */
export function setProjectBucket(
  checkouts: ReadonlyArray<EnvironmentProject>,
  name: string | null,
): void {
  void savePreferences({
    projectBuckets: {
      ...readPreferences().projectBuckets,
      ...chooseProjectBucket(checkouts, name),
    },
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
