import type { BottomTabBarProps } from "expo-router/js-tabs";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { font, navHeight, radius, tokens } from "../theme";
import { TabIcon, type TabName } from "./TabIcon";

const NAV_BOTTOM_PADDING = 18;

/**
 * Bottom navigation styled like `D-List`'s nav: 84 high, four equal columns, the active tab is an
 * olive-soft pill with icon + label, the others are muted icons only.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const bottom = Math.max(NAV_BOTTOM_PADDING, insets.bottom);
  return (
    <View
      role="tablist"
      style={[styles.bar, { height: navHeight - NAV_BOTTOM_PADDING + bottom, paddingBottom: bottom }]}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const options = descriptors[route.key]?.options;
        const label = typeof options?.title === "string" ? options.title : route.name;
        const name = route.name as TabName;
        const onPress = () => {
          const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        return (
          <Pressable
            key={route.key}
            testID={`tab-${route.name}`}
            role="tab"
            aria-label={label}
            aria-selected={focused}
            onPress={onPress}
            style={focused ? styles.activeCell : styles.cell}
          >
            {focused ? (
              <View style={styles.pill}>
                <TabIcon name={name} color={tokens.oliveDark} size={18} strokeWidth={2.2} />
                <Text style={styles.pillLabel} numberOfLines={1}>
                  {label}
                </Text>
              </View>
            ) : (
              <View style={styles.icon}>
                <TabIcon name={name} color={tokens.muted} size={22} strokeWidth={2} />
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    backgroundColor: tokens.bg,
  },
  cell: { flex: 1, minWidth: 0, alignItems: "stretch", justifyContent: "center" },
  // The active pill sizes to its label (with the mockup's quarter width as the minimum) so longer
  // labels such as "Есть дома" are not truncated; the icon-only tabs share the rest equally.
  activeCell: { flexGrow: 0, flexShrink: 0, minWidth: "25%", justifyContent: "center" },
  icon: { height: 46, alignItems: "center", justifyContent: "center" },
  pill: {
    height: 46,
    borderRadius: radius.pill,
    backgroundColor: tokens.oliveSoft,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
  },
  pillLabel: { fontFamily: font.bodyExtraBold, fontSize: 13, color: tokens.oliveDark, flexShrink: 1 },
});
