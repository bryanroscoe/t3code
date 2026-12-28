import {
  EMPTY_HOME_THREAD_FILTER,
  type HomeFilterMenu,
  type HomeFilterMenus,
  type HomeThreadFilter,
} from "@t3tools/client-runtime/state/home-thread-filter";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react-native";
import { Pressable, ScrollView } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Chip } from "../../components/ui/Chip";
import { ListFilterMenu } from "../layout/workspace/ListFilterMenu";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import {
  homeListFilterChoiceIcon,
  type HomeListFilterMenuEnvironment,
} from "./home-list-filter-menu";

export function ThreadListFilters(props: {
  readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
  readonly menus: HomeFilterMenus;
  readonly onlyEnvironmentId: EnvironmentId | null;
  readonly onFilterChange: (filter: HomeThreadFilter) => void;
  readonly selectionActive?: boolean;
  readonly onToggleSelectionMode?: () => void;
  /** List padding the scroller bleeds through so pills start where row content does. */
  readonly gutter: number;
}) {
  const gt = useGT();
  const { themeAppearance } = useAppearancePreferences();
  const { environment, project } = props.menus;
  const menuProps = (menu: HomeFilterMenu) => ({
    label: menu.label,
    active: menu.active,
    actions: menu.choices.map((choice) => ({
      id: choice.id,
      title: choice.title,
      image: homeListFilterChoiceIcon(choice, props.environments),
      state: choice.selected ? ("on" as const) : ("off" as const),
      attributes: { keepsMenuPresented: true },
    })),
    onSelect: (id: string) => {
      const choice = menu.choices.find((candidate) => candidate.id === id);
      if (choice) props.onFilterChange(choice.next);
    },
  });
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -props.gutter, overflow: "visible" }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 2, paddingBottom: 10, gap: 8 }}
    >
      {environment ? (
        <ListFilterMenu
          {...menuProps(environment)}
          selectionIcon={
            props.environments.find((entry) => entry.environmentId === props.onlyEnvironmentId)
              ?.icon
          }
          accessibilityLabel={gt`Filter threads by environment`}
        />
      ) : null}
      <ListFilterMenu {...menuProps(project)} accessibilityLabel={gt`Filter threads by project`} />
      {environment?.active || project.active ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Reset thread filters`}
          className="h-8 w-8 items-center justify-center"
          onPress={() => props.onFilterChange(EMPTY_HOME_THREAD_FILTER)}
        >
          <SymbolView name="xmark.circle.fill" size={18} tintColorClassName="accent-icon-muted" />
        </Pressable>
      ) : null}
      {props.onToggleSelectionMode ? (
        <Chip
          label={gt({ context: "verb, enters multi-select mode for threads" })`Select`}
          accessibilityLabel={props.selectionActive ? gt`Cancel selection` : gt`Select threads`}
          icon="checkmark.circle"
          selected={props.selectionActive}
          glass
          colorScheme={themeAppearance}
          onPress={props.onToggleSelectionMode}
        />
      ) : null}
    </ScrollView>
  );
}
