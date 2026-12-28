import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SidebarProjectGroupingMode } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { mSource, msg, type M } from "gt-i18n";

import {
  buildHomeProjectScopes,
  type HomeProjectFilter,
  type HomeProjectScope,
  resolveHomeProjectFilter,
  sortHomeProjectScopes,
} from "./homeProjectScopes.ts";
import type { EnvironmentProject, EnvironmentThreadShell } from "./models.ts";
import { listProjectBuckets, toggleProjectScopeKey } from "./projectBuckets.ts";
import { pickableProjectGroups } from "./projectGrouping.ts";

/** The computers a mobile thread list hides, and the projects and buckets it is narrowed to. */
export interface HomeThreadFilter {
  readonly excludedEnvironmentIds: ReadonlyArray<EnvironmentId>;
  readonly projectKeys: ReadonlyArray<string>;
}

export const EMPTY_HOME_THREAD_FILTER: HomeThreadFilter = {
  excludedEnvironmentIds: [],
  projectKeys: [],
};

/** The filter as a device keeps it. Versions that picked one of each still need their two fields. */
export const SavedHomeThreadFilter = Schema.Struct({
  environmentId: Schema.NullOr(EnvironmentId),
  projectKey: Schema.NullOr(Schema.String),
  excludedEnvironmentIds: Schema.optional(Schema.Array(EnvironmentId)),
  projectKeys: Schema.optional(Schema.Array(Schema.String)),
});
export type SavedHomeThreadFilter = typeof SavedHomeThreadFilter.Type;

export const toSavedHomeThreadFilter = (filter: HomeThreadFilter): SavedHomeThreadFilter => ({
  environmentId: null,
  projectKey: null,
  ...filter,
});

/** An earlier version's project carries over. Its one computer does not: that hid any added later. */
export const fromSavedHomeThreadFilter = (
  saved: SavedHomeThreadFilter | undefined,
): HomeThreadFilter => ({
  excludedEnvironmentIds: saved?.excludedEnvironmentIds ?? [],
  projectKeys: saved?.projectKeys ?? (saved?.projectKey ? [saved.projectKey] : []),
});

export interface ResolvedHomeThreadFilter {
  /** Changes whenever the filter starts showing something else. */
  readonly key: string;
  readonly active: boolean;
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  /** The computer the list is narrowed to, when it shows one of several. */
  readonly onlyEnvironmentId: EnvironmentId | null;
  /** Every project on the computers shown. */
  readonly projectScopes: ReadonlyArray<HomeProjectScope>;
  /** The same with hidden computers, whose projects are still in their buckets. */
  readonly everyProjectScope: ReadonlyArray<HomeProjectScope>;
  readonly projectFilter: HomeProjectFilter | null;
  /** Picks that only a hidden computer has. They count again once it is shown. */
  readonly hiddenProjectKeys: ReadonlyArray<string>;
}

/** The filter over the computers and projects there are now; a removed one no longer counts. */
export function resolveHomeThreadFilter(
  input: {
    readonly filter: HomeThreadFilter;
    readonly environmentIds: ReadonlyArray<EnvironmentId>;
    readonly projects: ReadonlyArray<EnvironmentProject>;
    readonly projectGroupingMode: SidebarProjectGroupingMode;
  },
  resolve: M = mSource,
): ResolvedHomeThreadFilter {
  const { filter, environmentIds, projects, projectGroupingMode } = input;
  const excludedEnvironmentIds = new Set(
    environmentIds.filter((id) => filter.excludedEnvironmentIds.includes(id)),
  );
  const shown = environmentIds.filter((id) => !excludedEnvironmentIds.has(id));
  const scopesWithout = (excluded: ReadonlySet<EnvironmentId>) =>
    buildHomeProjectScopes(
      { projects, excludedEnvironmentIds: excluded, projectGroupingMode },
      resolve,
    );
  const picks = { projectKeys: filter.projectKeys, projectGroupingMode };
  const projectScopes = scopesWithout(excludedEnvironmentIds);
  const projectFilter = resolveHomeProjectFilter(projectScopes, projects, picks);
  const everyProjectScope =
    excludedEnvironmentIds.size > 0 ? scopesWithout(new Set()) : projectScopes;
  const everyPick = resolveHomeProjectFilter(everyProjectScope, projects, picks);
  return {
    key: JSON.stringify([
      [...excludedEnvironmentIds].sort(),
      [...(projectFilter?.keys ?? [])].sort(),
    ]),
    active: excludedEnvironmentIds.size > 0 || projectFilter !== null,
    excludedEnvironmentIds,
    onlyEnvironmentId: excludedEnvironmentIds.size > 0 && shown.length === 1 ? shown[0]! : null,
    projectScopes,
    everyProjectScope,
    projectFilter,
    hiddenProjectKeys: (everyPick?.keys ?? []).filter((key) => !projectFilter?.keys.includes(key)),
  };
}

export interface HomeFilterChoice {
  readonly id: string;
  readonly kind: "all" | "environment" | "bucket" | "project";
  readonly title: string;
  readonly selected: boolean;
  readonly environmentId?: EnvironmentId;
  /** The filter after picking this. */
  readonly next: HomeThreadFilter;
  /** Picking this turns no other choice on or off, so an open menu that cannot redraw stays right. */
  readonly changesOnlyItself: boolean;
}

export interface HomeFilterMenu {
  /** What the menu is set to. */
  readonly label: string;
  readonly active: boolean;
  readonly choices: ReadonlyArray<HomeFilterChoice>;
}

export interface HomeFilterMenus {
  /** Null when there is only one computer to show. */
  readonly environment: HomeFilterMenu | null;
  readonly project: HomeFilterMenu;
}

/**
 * The menus that show or hide each computer and pick any number of projects and buckets.
 */
export function buildHomeFilterMenus(
  input: {
    readonly filter: HomeThreadFilter;
    readonly resolved: ResolvedHomeThreadFilter;
    readonly environments: ReadonlyArray<{
      readonly environmentId: EnvironmentId;
      readonly label: string;
    }>;
    readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  },
  resolve: M = mSource,
): HomeFilterMenus {
  const { filter, environments } = input;
  const { excludedEnvironmentIds, projectScopes, projectFilter } = input.resolved;
  const shown = environments.filter((entry) => !excludedEnvironmentIds.has(entry.environmentId));
  const allEnvironments = resolve(msg("All environments"));
  const allProjects = resolve(msg("All projects"));
  const scopes = pickableProjectGroups(
    sortHomeProjectScopes({
      scopes: projectScopes,
      threads: input.threads,
      pendingTasks: [],
      projectSortOrder: "updated_at",
    }),
  );
  const keys = projectFilter?.keys ?? [];
  const selectedProjects = new Set(projectFilter?.scopes.map((scope) => scope.key));
  const toggled = (key: string): HomeThreadFilter => ({
    ...filter,
    projectKeys: [
      ...input.resolved.hiddenProjectKeys,
      ...toggleProjectScopeKey({ groups: input.resolved.everyProjectScope, keys, key }),
    ],
  });
  const environment: HomeFilterMenu = {
    label:
      excludedEnvironmentIds.size === 0
        ? allEnvironments
        : shown.length === 0
          ? resolve(msg("No environments"))
          : shown.map((entry) => entry.label).join(", "),
    active: excludedEnvironmentIds.size > 0,
    choices: [
      {
        id: "environment:all",
        kind: "all",
        title: allEnvironments,
        selected: excludedEnvironmentIds.size === 0,
        next: { ...filter, excludedEnvironmentIds: [] },
        changesOnlyItself: false,
      },
      ...environments.map(({ environmentId, label }) => ({
        id: `environment:${JSON.stringify(environmentId)}`,
        kind: "environment" as const,
        title: label,
        selected: !excludedEnvironmentIds.has(environmentId),
        environmentId,
        next: {
          ...filter,
          excludedEnvironmentIds: excludedEnvironmentIds.has(environmentId)
            ? filter.excludedEnvironmentIds.filter((id) => id !== environmentId)
            : [...filter.excludedEnvironmentIds, environmentId],
        },
        changesOnlyItself:
          excludedEnvironmentIds.size > (excludedEnvironmentIds.has(environmentId) ? 1 : 0),
      })),
    ],
  };
  return {
    environment: environments.length > 1 || environment.active ? environment : null,
    project: {
      label: projectFilter?.title ?? allProjects,
      active: projectFilter !== null,
      choices: [
        {
          id: "project:all",
          kind: "all",
          title: allProjects,
          selected: projectFilter === null,
          next: { ...filter, projectKeys: [] },
          changesOnlyItself: false,
        },
        ...listProjectBuckets(scopes).map((bucket) => ({
          id: `bucket:${JSON.stringify(bucket.key)}`,
          kind: "bucket" as const,
          title: bucket.name,
          selected: keys.includes(bucket.key),
          next: toggled(bucket.key),
          changesOnlyItself: false,
        })),
        ...scopes.map((scope) => ({
          id: `project:${JSON.stringify(scope.key)}`,
          kind: "project" as const,
          title: scope.title,
          selected: selectedProjects.has(scope.key),
          next: toggled(scope.key),
          changesOnlyItself: selectedProjects.has(scope.key)
            ? keys.includes(scope.key) && keys.length > 1
            : keys.length > 0,
        })),
      ],
    },
  };
}
