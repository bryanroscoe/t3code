import type {
  HomeFilterChoice,
  HomeFilterMenu,
  HomeFilterMenus,
  HomeThreadFilter,
} from "@t3tools/client-runtime/state/home-thread-filter";
import { orderPinnedEnvironmentsFirst } from "@t3tools/client-runtime/state/presentation";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { mSource, msg } from "gt-react-native";

import { ENVIRONMENT_MACHINE_SYMBOLS } from "../../components/EnvironmentMachineSymbol";
import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import type { MessageResolver } from "../../i18n/messages";
import type { WorkspaceEnvironment } from "../../state/workspaceModel";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly icon: (typeof ENVIRONMENT_MACHINE_SYMBOLS)[EnvironmentMachineKind];
}

export function homeListFilterEnvironments(
  environments: ReadonlyArray<WorkspaceEnvironment>,
  machineByEnvironmentId: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>,
) {
  return orderPinnedEnvironmentsFirst(
    Arr.sort(
      environments
        .filter((environment) => environment.isEnabled)
        .map((environment) => ({
          environmentId: environment.environmentId,
          label: environment.environmentLabel,
          icon: ENVIRONMENT_MACHINE_SYMBOLS[
            machineByEnvironmentId.get(environment.environmentId) ?? "server"
          ],
          connectionState: environment.connectionState,
          isPinned: environment.isPinned,
        })),
      Order.mapInput(Order.String, (environment: { readonly label: string }) => environment.label),
    ),
    (environment) => environment.isPinned,
  );
}

/** The filter's choices as menu rows; a computer's row shows what kind of machine it is. */
export function homeListFilterChoiceIcon(
  choice: HomeFilterChoice,
  environments: ReadonlyArray<HomeListFilterMenuEnvironment>,
): string | undefined {
  if (choice.kind === "bucket") return "folder";
  return environments.find((entry) => entry.environmentId === choice.environmentId)?.icon;
}

export function buildHomeListFilterMenuItems(
  props: {
    readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
    readonly menus: HomeFilterMenus;
    readonly onFilterChange: (filter: HomeThreadFilter) => void;
    readonly onSelectThreads?: () => void;
  },
  resolve: MessageResolver = mSource,
): AppBarMenuItem[] {
  const choiceItems = (menu: HomeFilterMenu) =>
    menu.choices.map((choice) => ({
      id: choice.id,
      title: choice.title,
      icon: homeListFilterChoiceIcon(choice, props.environments),
      selected: choice.selected,
      keepsMenuPresented: true,
      onPress: () => props.onFilterChange(choice.next),
    }));
  const { environment, project } = props.menus;
  return [
    ...(props.onSelectThreads
      ? [
          {
            id: "select-threads",
            title: resolve(msg("Select threads")),
            icon: "checkmark.circle",
            onPress: props.onSelectThreads,
          },
        ]
      : []),
    ...(environment
      ? [
          {
            id: "environment",
            title: resolve(msg({ context: "filter menu heading" })`Environment`),
            items: choiceItems(environment),
          },
        ]
      : []),
    ...(project.choices.length > 1
      ? [
          {
            id: "project",
            title: resolve(msg({ context: "filter menu heading" })`Project`),
            items: choiceItems(project),
          },
        ]
      : []),
  ];
}
