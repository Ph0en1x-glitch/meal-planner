import { decimal, formatQuantity, roundQuantity } from "./format";

const t = ((key: string) => ({ "common.units.g": "g", "common.units.ml": "ml", "common.units.pcs": "pcs",
  "common.units.kg": "kg", "common.units.l": "l" })[key] ?? `?${key}`) as never;

describe("decimal", () => {
  it("keeps one decimal with the language's mark", () => {
    expect(decimal(1.25, "en")).toBe("1.3");
    expect(decimal(1.5, "ru")).toBe("1,5");
    expect(decimal(2, "cs")).toBe("2");
  });
});

describe("formatQuantity", () => {
  it("prints the amount with the common unit keys", () => {
    expect(formatQuantity(250, "g", t, "en")).toBe("250 g");
    expect(formatQuantity(330, "ml", t, "en")).toBe("330 ml");
    expect(formatQuantity(1.5, "pcs", t, "ru")).toBe("1,5 pcs");
  });

  it("switches to kg and l from 1000", () => {
    expect(formatQuantity(1500, "g", t, "cs")).toBe("1,5 kg");
    expect(formatQuantity(1000, "ml", t, "en")).toBe("1 l");
    expect(formatQuantity(1000, "pcs", t, "en")).toBe("1000 pcs");
  });
});

describe("roundQuantity", () => {
  it("rounds g and ml under 10 to the gram, at least 1", () => {
    expect(roundQuantity(2.5, "g")).toBe(3);
    expect(roundQuantity(0.25, "g")).toBe(1);
    expect(roundQuantity(9.4, "ml")).toBe(9);
  });

  it("rounds g and ml from 10 to 5", () => {
    expect(roundQuantity(12, "g")).toBe(10);
    expect(roundQuantity(97.5, "g")).toBe(100);
    expect(roundQuantity(82.5, "ml")).toBe(85);
  });

  it("rounds pcs to 0.5, at least 0.5", () => {
    expect(roundQuantity(0.2, "pcs")).toBe(0.5);
    expect(roundQuantity(3.75, "pcs")).toBe(4);
    expect(roundQuantity(1.4, "pcs")).toBe(1.5);
  });

  it("leaves zero and negatives at zero", () => {
    expect(roundQuantity(0, "g")).toBe(0);
    expect(roundQuantity(-3, "pcs")).toBe(0);
  });
});
