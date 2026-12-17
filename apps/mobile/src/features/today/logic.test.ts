jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));

import { defaultTodayMeal, occasionsForToday, pickDateLabel, SWIPE_DISTANCE, swipeDownOutcome } from "./logic";

// Prague is UTC+1 in December.
const at = (utcHour: number, minute = 0) => new Date(Date.UTC(2026, 11, 17, utcHour, minute));

describe("defaultTodayMeal", () => {
  it("follows the Prague hour: breakfast before 11, lunch before 15, dinner after", () => {
    expect(defaultTodayMeal(at(5))).toBe("breakfast"); // 06:00
    expect(defaultTodayMeal(at(9, 59))).toBe("breakfast"); // 10:59
    expect(defaultTodayMeal(at(10))).toBe("lunch"); // 11:00
    expect(defaultTodayMeal(at(13, 59))).toBe("lunch"); // 14:59
    expect(defaultTodayMeal(at(14))).toBe("dinner"); // 15:00
    expect(defaultTodayMeal(at(22))).toBe("dinner"); // 23:00
  });
});

describe("occasionsForToday", () => {
  it("offers breakfast_in_bed only for breakfast", () => {
    expect(occasionsForToday("breakfast")).toEqual(["breakfast_in_bed"]);
    expect(occasionsForToday("dinner")).not.toContain("breakfast_in_bed");
    expect(occasionsForToday("lunch").length).toBeGreaterThan(3);
  });
});

describe("swipeDownOutcome", () => {
  it("rerolls past the distance or on a fast downward flick, otherwise springs back", () => {
    expect(swipeDownOutcome(SWIPE_DISTANCE + 1, 0)).toBe("reroll");
    expect(swipeDownOutcome(SWIPE_DISTANCE - 10, 0)).toBe("cancel");
    expect(swipeDownOutcome(40, 1200)).toBe("reroll");
    expect(swipeDownOutcome(10, 1200)).toBe("cancel"); // a flick needs some travel
    expect(swipeDownOutcome(SWIPE_DISTANCE + 20, -900)).toBe("cancel"); // pulled back up
    expect(swipeDownOutcome(-50, 0)).toBe("cancel");
  });
});

describe("pickDateLabel", () => {
  it("names the pick's day in the app language", () => {
    expect(pickDateLabel("2026-12-16", "ru")).toBe("16 декабря");
    expect(pickDateLabel("2026-12-16", "en")).toMatch(/December 16/);
  });
});
