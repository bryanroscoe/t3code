import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  chooseProjectBucket,
  SavedProjectBuckets,
  startProjectBucketSync,
} from "@t3tools/client-runtime/state/project-buckets";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../connection/catalog";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { serverEnvironment } from "./server";

const STORAGE_KEY = "t3code:project-buckets:v1";
const NONE_SAVED: SavedProjectBuckets = {};

const readSaved = () => readLocalStorageValue(STORAGE_KEY, NONE_SAVED, SavedProjectBuckets);

export const savedProjectBucketsAtom = Atom.make<SavedProjectBuckets>((get) => {
  if (typeof window !== "undefined") {
    get.addFinalizer(subscribeLocalStorageKey(STORAGE_KEY, () => get.setSelf(readSaved())));
  }
  return readSaved();
}).pipe(Atom.withLabel("web-saved-project-buckets"));

/** Files a project's checkouts under `name`, or under no bucket, here and on their computers. */
export function setProjectBucket(
  checkouts: ReadonlyArray<EnvironmentProject>,
  name: string | null,
): void {
  const choice = chooseProjectBucket(checkouts, name);
  writeLocalStorageValue(
    STORAGE_KEY,
    (saved) => ({ ...saved, ...choice }),
    NONE_SAVED,
    SavedProjectBuckets,
    { keepRejected: true },
  );
}

export function startProjectBuckets(): () => void {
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
