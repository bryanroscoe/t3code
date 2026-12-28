import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  PROJECT_BUCKET_NAME_MAX_LENGTH,
  type ProjectBucketAssignment,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";

// Like the scratch scope key, a NUL keeps these apart from every project key.
const BUCKET_SCOPE_PREFIX = "\0bucket:";

/** The project filter's key for a bucket. Names that differ only in case are one bucket. */
export function projectBucketScopeKey(name: string): string {
  return `${BUCKET_SCOPE_PREFIX}${name.toLowerCase()}`;
}

export function isProjectBucketScopeKey(key: string): boolean {
  return key.startsWith(BUCKET_SCOPE_PREFIX);
}

/** The name a bucket is saved under, or null when `input` holds none. */
export function projectBucketName(input: string): string | null {
  return input.trim().slice(0, PROJECT_BUCKET_NAME_MAX_LENGTH).trim() || null;
}

/** The bucket a project's checkouts share: the newest choice, so one made while a computer was off wins. */
export function newestProjectBucket(
  projects: ReadonlyArray<{ readonly bucketAssignment?: ProjectBucketAssignment }>,
): string | undefined {
  let newest: ProjectBucketAssignment | undefined;
  for (const { bucketAssignment: bucket } of projects) {
    if (
      bucket !== undefined &&
      (newest === undefined ||
        bucket.setAt > newest.setAt ||
        (bucket.setAt === newest.setAt && (bucket.name ?? "") > (newest.name ?? "")))
    ) {
      newest = bucket;
    }
  }
  return newest?.name ?? undefined;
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
  if (keys.includes(key)) return keys.filter((candidate) => candidate !== key);
  const inBucket = (bucketKey: string) =>
    groups.filter(
      (group) =>
        !group.archived &&
        group.bucket !== undefined &&
        projectBucketScopeKey(group.bucket) === bucketKey,
    );
  if (isProjectBucketScopeKey(key)) {
    const covered = new Set(inBucket(key).map((group) => group.key));
    return [...keys.filter((candidate) => !covered.has(candidate)), key];
  }
  const bucket = groups.find((group) => group.key === key)?.bucket;
  const bucketKey = bucket === undefined ? undefined : projectBucketScopeKey(bucket);
  if (bucketKey === undefined || !keys.includes(bucketKey)) return [...keys, key];
  return [
    ...keys.filter((candidate) => candidate !== bucketKey),
    ...inBucket(bucketKey).flatMap((group) => (group.key === key ? [] : [group.key])),
  ];
}

interface BucketedCheckout {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly bucketAssignment?: ProjectBucketAssignment;
}

/**
 * Files a project under `name`, or under no bucket, with one settings patch per computer that
 * `readSettings` can reach. A computer that is off keeps its older choice, which loses to this one.
 */
export function planProjectBucket(input: {
  readonly checkouts: ReadonlyArray<BucketedCheckout>;
  readonly name: string | null;
  readonly readSettings: (
    environmentId: EnvironmentId,
  ) => Pick<ServerSettings, "projectSettingsOverrides"> | null;
}): Array<{ readonly environmentId: EnvironmentId; readonly patch: ServerSettingsPatch }> {
  // A clock that runs behind must still beat the choice this one replaces.
  const setAtMillis = input.checkouts.reduce(
    (latest, { bucketAssignment }) =>
      Math.max(latest, (Date.parse(bucketAssignment?.setAt ?? "") || 0) + 1),
    DateTime.toEpochMillis(DateTime.nowUnsafe()),
  );
  const setAt = DateTime.formatIso(DateTime.makeUnsafe(setAtMillis));
  return [...new Set(input.checkouts.map((checkout) => checkout.environmentId))].flatMap(
    (environmentId) => {
      const settings = input.readSettings(environmentId);
      if (settings === null) return [];
      return [
        {
          environmentId,
          patch: {
            projectSettingsOverrides: Object.fromEntries(
              input.checkouts
                .filter((checkout) => checkout.environmentId === environmentId)
                .map(({ id }) => [
                  id,
                  {
                    ...settings.projectSettingsOverrides[id],
                    projectBucket: { name: input.name, setAt },
                  },
                ]),
            ),
          },
        },
      ];
    },
  );
}
