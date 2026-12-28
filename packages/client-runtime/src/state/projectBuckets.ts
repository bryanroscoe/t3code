import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  PROJECT_BUCKET_NAME_MAX_LENGTH,
  ProjectBucketAssignment,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/settings";
import { newerProjectBucket } from "@t3tools/shared/serverSettings";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import type { SupervisorConnectionState } from "../connection/model.ts";
import { projectKey } from "./entities.ts";
import type { EnvironmentProject } from "./models.ts";

// Like the scratch scope key, a NUL keeps these apart from every project key.
const BUCKET_SCOPE_PREFIX = "\0bucket:";

/** The project filter's key for a bucket. Names that differ only in case are one bucket. */
export function projectBucketScopeKey(name: string): string {
  return `${BUCKET_SCOPE_PREFIX}${name.toLowerCase()}`;
}

export function isProjectBucketScopeKey(key: string): boolean {
  return key.startsWith(BUCKET_SCOPE_PREFIX);
}

/** The bucket a project's checkouts share. */
export function newestProjectBucket(
  projects: ReadonlyArray<{ readonly bucketAssignment?: ProjectBucketAssignment }>,
): string | undefined {
  return (
    projects.reduce<ProjectBucketAssignment | undefined>(
      (newest, { bucketAssignment }) => newerProjectBucket(newest, bucketAssignment),
      undefined,
    )?.name ?? undefined
  );
}

export interface ProjectBucket {
  readonly key: string;
  readonly name: string;
}

interface ProjectScopeGroup {
  readonly key: string;
  readonly bucket?: string | undefined;
  readonly archived: boolean;
}

/** The buckets in use, by name. A bucket exists while a project that is not archived is in it. */
export function listProjectBuckets(
  groups: ReadonlyArray<Pick<ProjectScopeGroup, "bucket" | "archived">>,
): ProjectBucket[] {
  const nameByKey = new Map<string, string>();
  for (const { bucket, archived } of groups) {
    if (bucket === undefined || archived) continue;
    const key = projectBucketScopeKey(bucket);
    const name = nameByKey.get(key);
    if (name === undefined || bucket < name) nameByKey.set(key, bucket);
  }
  return [...nameByKey]
    .map(([key, name]) => ({ key, name }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

/** The buckets a project can move to: those in use, and its own if only archived projects are in it. */
export function projectBucketChoices(
  groups: ReadonlyArray<Pick<ProjectScopeGroup, "bucket" | "archived">>,
  bucket: string | undefined,
): ProjectBucket[] {
  const inUse = listProjectBuckets(groups);
  if (bucket === undefined) return inUse;
  const key = projectBucketScopeKey(bucket);
  return inUse.some((choice) => choice.key === key) ? inUse : [...inUse, { key, name: bucket }];
}

/** The bucket a typed name means: an existing one whatever its case, or a new one. Null when blank. */
export function projectBucketName(
  input: string,
  choices: ReadonlyArray<ProjectBucket>,
): string | null {
  const name = input.trim().slice(0, PROJECT_BUCKET_NAME_MAX_LENGTH).trim();
  if (name === "") return null;
  const key = projectBucketScopeKey(name);
  return choices.find((choice) => choice.key === key)?.name ?? name;
}

export function isProjectGroupInScope(
  group: Pick<ProjectScopeGroup, "key" | "bucket">,
  scopeKeys: ReadonlyArray<string>,
): boolean {
  return (
    scopeKeys.includes(group.key) ||
    (group.bucket !== undefined && scopeKeys.includes(projectBucketScopeKey(group.bucket)))
  );
}

/** What the filter is showing, as the user picked it: bucket names, then the projects outside them. */
export function projectScopeNames(
  groups: ReadonlyArray<ProjectScopeGroup & { readonly label: string }>,
  scopeKeys: ReadonlyArray<string>,
): string[] {
  const buckets = listProjectBuckets(groups).filter((bucket) => scopeKeys.includes(bucket.key));
  const covered = new Set(buckets.map((bucket) => bucket.key));
  return [
    ...buckets.map((bucket) => bucket.name),
    ...groups.flatMap((group) =>
      !group.archived &&
      scopeKeys.includes(group.key) &&
      (group.bucket === undefined || !covered.has(projectBucketScopeKey(group.bucket)))
        ? [group.label]
        : [],
    ),
  ];
}

/**
 * Adds a project or bucket to the filter, or takes it out. Taking one project out of a selected
 * bucket leaves the bucket's other projects selected.
 */
export function toggleProjectScopeKey(input: {
  readonly groups: ReadonlyArray<ProjectScopeGroup>;
  readonly keys: ReadonlyArray<string>;
  readonly key: string;
}): string[] {
  const { groups, keys, key } = input;
  const others = keys.filter((candidate) => candidate !== key);
  const inBucket = (bucketKey: string) =>
    groups.flatMap((group) =>
      !group.archived &&
      group.bucket !== undefined &&
      projectBucketScopeKey(group.bucket) === bucketKey
        ? [group.key]
        : [],
    );
  if (isProjectBucketScopeKey(key)) {
    if (keys.includes(key)) return others;
    const covered = new Set(inBucket(key));
    return [...others.filter((candidate) => !covered.has(candidate)), key];
  }
  const bucket = groups.find((group) => group.key === key)?.bucket;
  const bucketKey = bucket === undefined ? undefined : projectBucketScopeKey(bucket);
  if (bucketKey !== undefined && keys.includes(bucketKey)) {
    const rest = [...others.filter((candidate) => candidate !== bucketKey), ...inBucket(bucketKey)];
    return [...new Set(rest)].filter((candidate) => candidate !== key);
  }
  return keys.includes(key) ? others : [...keys, key];
}

/**
 * The buckets chosen on this device, by project key. Each is also sent to the project's computer,
 * where the other devices read it; one chosen while that computer is off goes out when it returns.
 */
export const SavedProjectBuckets = Schema.Record(Schema.String, ProjectBucketAssignment);
export type SavedProjectBuckets = typeof SavedProjectBuckets.Type;

/** The choice that files every checkout of a project under `name`, or under no bucket. Empty when it already is. */
export function chooseProjectBucket(
  checkouts: ReadonlyArray<Pick<EnvironmentProject, "environmentId" | "id" | "bucketAssignment">>,
  name: string | null,
): SavedProjectBuckets {
  if (checkouts.every(({ bucketAssignment }) => (bucketAssignment?.name ?? null) === name))
    return {};
  // A clock that runs behind must still beat the choice this one replaces.
  const setAtMillis = checkouts.reduce(
    (latest, { bucketAssignment }) =>
      Math.max(latest, (Date.parse(bucketAssignment?.setAt ?? "") || 0) + 1),
    DateTime.toEpochMillis(DateTime.nowUnsafe()),
  );
  const assignment = { name, setAt: DateTime.formatIso(DateTime.makeUnsafe(setAtMillis)) };
  return Object.fromEntries(
    checkouts.map(({ environmentId, id }) => [
      projectKey({ environmentId, projectId: id }),
      assignment,
    ]),
  );
}

/** Sends each project's bucket to its computer, when that holds an older one or none. Returns the function that stops it. */
export function startProjectBucketSync(input: {
  readonly registry: AtomRegistry.AtomRegistry;
  /** The projects there are, with the newer of the bucket saved here and their computer's. */
  readonly projectsAtom: Atom.Atom<ReadonlyArray<EnvironmentProject>>;
  readonly connectionStateAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<AsyncResult.AsyncResult<SupervisorConnectionState, unknown>>;
  readonly settingsValueAtom: (environmentId: EnvironmentId) => Atom.Atom<ServerSettings | null>;
  readonly send: (environmentId: EnvironmentId, patch: ServerSettingsPatch) => void;
}): () => void {
  const pendingAtom = Atom.make((get) => {
    const pending = new Map<EnvironmentId, Record<string, ProjectBucketAssignment>>();
    for (const { environmentId, id, bucketAssignment } of get(input.projectsAtom)) {
      if (bucketAssignment === undefined) continue;
      const settings = get(input.settingsValueAtom(environmentId));
      if (settings === null) continue;
      const stored = settings.projectSettingsOverrides[id]?.projectBucket;
      if (newerProjectBucket(stored, bucketAssignment) === stored) continue;
      pending.set(environmentId, { ...pending.get(environmentId), [id]: bucketAssignment });
    }
    return [...pending].flatMap(([environmentId, setProjectBuckets]) => {
      const connection = AsyncResult.getOrElse(
        get(input.connectionStateAtom(environmentId)),
        () => null,
      );
      return connection?.phase === "connected"
        ? [{ environmentId, generation: connection.generation, patch: { setProjectBuckets } }]
        : [];
    });
  }).pipe(Atom.withLabel("environment-data:project-buckets:pending"));
  // A server from before buckets drops them, so one connection is told each choice only once.
  const sent = new Map<EnvironmentId, string>();
  return input.registry.subscribe(
    pendingAtom,
    (pending) => {
      for (const { environmentId, generation, patch } of pending) {
        const attempt = JSON.stringify([generation, patch]);
        if (sent.get(environmentId) === attempt) continue;
        sent.set(environmentId, attempt);
        input.send(environmentId, patch);
      }
    },
    { immediate: true },
  );
}
