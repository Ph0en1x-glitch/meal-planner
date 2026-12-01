jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);

import { act, render, screen } from "@testing-library/react-native";

import { Plate } from "./Plate";

const recipe = { id: "r1", photoPath: "r1.webp" };
/** expo-image's host view (it carries the cache policy). */
const images = () => screen.root!.queryAll((n) => String(n.type).includes("ExpoImage"));
const uriOf = (img: { props: Record<string, unknown> }) => {
  const src = img.props.source as { uri: string } | { uri: string }[];
  return Array.isArray(src) ? src[0]!.uri : src.uri;
};
const fallbackShown = () => screen.root!.queryAll((n) => n.props.accessibilityElementsHidden === true).length > 0;

it("loads the photo with expo-image, cached in memory and on disk, keyed by its uri", async () => {
  await render(<Plate recipe={recipe} size={236} />);
  const [img] = images();
  expect(img!.props.cachePolicy).toBe("memory-disk");
  expect(uriOf(img!)).toMatch(/\/recipe-photos\/full\/r1\.webp$/);
  expect(img!.props.recyclingKey).toBe(uriOf(img!));
  expect(fallbackShown()).toBe(true); // the drawn plate until the photo has loaded

  await act(async () => img!.props.onLoad?.({ nativeEvent: { cacheType: "disk", source: { url: uriOf(img!), width: 768, height: 768 } } }));
  expect(fallbackShown()).toBe(false);
});

it("keeps the drawn plate when the photo fails, and draws it without a photo", async () => {
  const { rerender } = await render(<Plate recipe={recipe} size={100} />);
  expect(uriOf(images()[0]!)).toMatch(/\/thumb\//);
  await act(async () => images()[0]!.props.onError?.({ nativeEvent: { error: "404" } }));
  expect(images()).toHaveLength(0);
  expect(fallbackShown()).toBe(true);

  await rerender(<Plate recipe={{ id: "r2", photoPath: null }} size={100} />);
  expect(images()).toHaveLength(0);
  expect(fallbackShown()).toBe(true);
});
