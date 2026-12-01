import Svg, { Circle, Path } from "react-native-svg";

export type IconName = "back" | "check" | "plus" | "minus" | "close" | "search" | "info" | "alert";

type Props = { name: IconName; color: string; size?: number; strokeWidth?: number };

/** Stroke icons in the variant D style (24×24 viewBox, round caps). Decorative: hidden from accessibility. */
export function Icon({ name, color, size = 20, strokeWidth = 2.2 }: Props) {
  const p = { fill: "none", stroke: color, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {name === "back" && <Path d="M15 5l-7 7 7 7" {...p} />}
      {name === "check" && <Path d="M5 12.5l4.5 4.5L19 7.5" {...p} />}
      {name === "plus" && <Path d="M12 5v14M5 12h14" {...p} />}
      {name === "minus" && <Path d="M5 12h14" {...p} />}
      {name === "close" && <Path d="M6 6l12 12M18 6L6 18" {...p} />}
      {name === "search" && (
        <>
          <Circle cx={11} cy={11} r={6.5} {...p} />
          <Path d="M16 16l4 4" {...p} />
        </>
      )}
      {name === "info" && (
        <>
          <Circle cx={12} cy={12} r={9} {...p} />
          <Path d="M12 11v5M12 7.5v.5" {...p} />
        </>
      )}
      {name === "alert" && (
        <>
          <Path d="M12 3.5l9.5 16.5h-19z" {...p} />
          <Path d="M12 10v4.5M12 17.2v.3" {...p} />
        </>
      )}
    </Svg>
  );
}
