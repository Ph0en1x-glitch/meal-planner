jest.mock("../lib/supabase", () => require("./testing/mocks").supabaseModule);

import { photoUrl } from "./photos";

it("builds the exact public storage URL", () => {
  expect(photoUrl("borscht.webp", "thumb")).toBe(
    "https://ssmrmhapfpoflqtwccgr.supabase.co/storage/v1/object/public/recipe-photos/thumb/borscht.webp",
  );
  expect(photoUrl("borscht.webp", "full")).toBe(
    "https://ssmrmhapfpoflqtwccgr.supabase.co/storage/v1/object/public/recipe-photos/full/borscht.webp",
  );
});

it("maps a null photo_path to null", () => {
  expect(photoUrl(null, "full")).toBeNull();
});
