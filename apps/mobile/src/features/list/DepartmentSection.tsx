import type { ReactNode } from "react";
import { View } from "react-native";

import { SectionTitle } from "../../components/SectionTitle";

/** An uppercase muted department heading followed by its rows. */
export function DepartmentSection({ department, title, children }: { department: string; title: string; children: ReactNode }) {
  return (
    <View testID={`department-${department}`} style={{ gap: 14 }}>
      <SectionTitle>{title}</SectionTitle>
      <View>{children}</View>
    </View>
  );
}
