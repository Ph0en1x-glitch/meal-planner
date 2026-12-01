import { StyleSheet, Text, View } from "react-native";

import { font, tokens } from "../theme";
import { Card } from "./Card";
import { Icon } from "./Icon";

/**
 * An inline message with an icon in a white circle (`D-Home` savings strip). info: grey; warning:
 * tomato (health and safety notes such as the coeliac notice).
 */
export function Notice({ tone = "info", title, text, testID }: {
  tone?: "info" | "warning"; title?: string; text: string; testID?: string;
}) {
  const warn = tone === "warning";
  return (
    <Card tone={warn ? "tomato" : "soft"} testID={testID} style={styles.card}>
      <View style={styles.icon}>
        <Icon name={warn ? "alert" : "info"} color={warn ? tokens.tomato : tokens.muted} size={18} />
      </View>
      <View style={styles.texts}>
        {title ? <Text style={[styles.title, warn && { color: tokens.tomatoInk }]}>{title}</Text> : null}
        <Text style={[styles.text, warn && { color: tokens.tomatoInk }]}>{text}</Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  icon: { width: 32, height: 32, borderRadius: 16, backgroundColor: tokens.bg, alignItems: "center", justifyContent: "center" },
  texts: { flex: 1, gap: 2 },
  title: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.ink },
  text: { fontFamily: font.bodyMedium, fontSize: 13, lineHeight: 18, color: tokens.muted },
});
