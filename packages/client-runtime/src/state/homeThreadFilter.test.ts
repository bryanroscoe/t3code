import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import {
  buildHomeFilterMenus,
  fromSavedHomeThreadFilter,
  type HomeThreadFilter,
  resolveHomeThreadFilter,
} from "./homeThreadFilter.ts";
import type { EnvironmentProject } from "./models.ts";

const laptop = EnvironmentId.make("laptop");
const desktop = EnvironmentId.make("desktop");
const environments = [
  { environmentId: laptop, label: "Laptop" },
  { environmentId: desktop, label: "Desktop" },
];

const project = (environmentId: EnvironmentId, name: string, bucket?: string) =>
  ({
    environmentId,
    id: ProjectId.make(name),
    title: name,
    workspaceRoot: `/code/${name}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...(bucket === undefined
      ? {}
      : { bucketAssignment: { name: bucket, setAt: "2026-01-01T00:00:00.000Z" } }),
  }) as EnvironmentProject;
const projects = [
  project(laptop, "app", "Work"),
  project(laptop, "notes"),
  project(desktop, "site", "Work"),
];

function open(filter: HomeThreadFilter) {
  const resolved = resolveHomeThreadFilter({
    filter,
    environmentIds: environments.map((entry) => entry.environmentId),
    projects,
    projectGroupingMode: "repository",
  });
  const menus = buildHomeFilterMenus({ filter, resolved, environments, threads: [] });
  return {
    resolved,
    listed: resolved.projectFilter?.projectRefs.map((ref) => ref.projectId).sort(),
    label: menus.project.label,
    pick: (title: string) =>
      open(
        [...menus.environment!.choices, ...menus.project.choices].find(
          (choice) => choice.title === title,
        )!.next,
      ),
  };
}

it("narrows by several projects, a bucket and the computers shown at once", () => {
  const all = open(fromSavedHomeThreadFilter(undefined));
  expect(all.resolved.active).toBe(false);

  const work = all.pick("Work");
  expect(work.label).toBe("Work");
  expect(work.listed).toEqual(["app", "site"]);
  expect(work.pick("notes").listed).toEqual(["app", "notes", "site"]);
  expect(work.pick("site").listed).toEqual(["app"]);

  const laptopOnly = work.pick("Desktop");
  expect(laptopOnly.resolved.onlyEnvironmentId).toBe(laptop);
  expect(laptopOnly.listed).toEqual(["app"]);
  expect(laptopOnly.pick("Desktop").listed).toEqual(["app", "site"]);

  // A pick on a hidden computer outlives the picks made while it is hidden.
  const site = work.pick("app").pick("Desktop");
  expect(site.resolved.projectFilter).toBeNull();
  expect(site.pick("notes").pick("Desktop").listed).toEqual(["notes", "site"]);
  // So does the hidden part of a bucket when one of its other projects is taken out.
  expect(laptopOnly.pick("app").pick("Desktop").listed).toEqual(["site"]);
});

it("keeps the project an earlier version saved", () => {
  const [projectKey] = open(fromSavedHomeThreadFilter(undefined)).pick("notes").resolved
    .projectFilter!.keys;
  expect(
    open(fromSavedHomeThreadFilter({ environmentId: laptop, projectKey: projectKey! })).listed,
  ).toEqual(["notes"]);
});
