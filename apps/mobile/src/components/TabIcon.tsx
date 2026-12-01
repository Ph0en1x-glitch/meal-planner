import Svg, { Circle, Path, Rect } from "react-native-svg";

import type { TabRoute } from "../navigation/routes";

export type TabName = TabRoute;

type Props = { name: TabName; color: string; size: number; strokeWidth: number };

/** Stroke icons copied from the variant D mockups (24×24 viewBox). */
export function TabIcon({ name, color, size, strokeWidth }: Props) {
  const common = { fill: "none", stroke: color, strokeWidth } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {name === "menu" && (
        <>
          <Rect x={3} y={5} width={18} height={16} rx={3} {...common} />
          <Path d="M3 10h18" {...common} />
        </>
      )}
      {name === "list" && <Path d="M5 7h14l-1.5 12h-11z" {...common} />}
      {name === "pantry" && (
        <>
          <Path d="M3 10l9-6 9 6v10H3z" {...common} />
          <Path d="M9 20v-6h6v6" {...common} />
        </>
      )}
      {name === "family" && (
        <>
          <Circle cx={9} cy={8} r={3} {...common} />
          <Path d="M3 20c0-3 3-5 6-5s6 2 6 5" {...common} />
        </>
      )}
    </Svg>
  );
}
