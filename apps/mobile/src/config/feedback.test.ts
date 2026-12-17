import { FEEDBACK_EMAIL, feedbackBody, feedbackMailto, platformLabel } from "./feedback";

const info = {
  subject: "Planeat — вопрос или предложение",
  infoTitle: "Служебная информация",
  version: "1.0.0",
  platform: "android",
  platformVersion: 34,
  language: "ru",
};

/** Parse a mailto URL back into its address and decoded query fields. */
function parse(url: string) {
  const m = url.match(/^mailto:([^?]+)\?(.*)$/);
  if (!m) throw new Error(`not a mailto: ${url}`);
  const fields = Object.fromEntries(
    m[2]!.split("&").map((kv) => {
      const [k, v = ""] = kv.split("=");
      return [k!, decodeURIComponent(v)];
    }),
  );
  return { to: m[1]!, ...fields } as { to: string; subject: string; body: string };
}

describe("feedback mailto", () => {
  it("goes to the one feedback address", () => {
    expect(FEEDBACK_EMAIL).toBe("phoenix.it.contact@gmail.com");
    expect(parse(feedbackMailto(info)).to).toBe("phoenix.it.contact@gmail.com");
  });

  it("carries the subject, encoded", () => {
    const url = feedbackMailto(info);
    expect(parse(url).subject).toBe("Planeat — вопрос или предложение");
    // Nothing that a mail app could read as a separator is left raw.
    const query = url.slice(url.indexOf("?") + 1);
    expect(query).not.toMatch(/[ \n—а-я]/i);
    expect(query.split("&")).toHaveLength(2);
  });

  it("encodes characters that would break the query (&, =, ?, #, +)", () => {
    const url = feedbackMailto({ ...info, subject: "A&B=C?D#E+F" });
    expect(parse(url).subject).toBe("A&B=C?D#E+F");
    expect(url).toContain("A%26B%3DC%3FD%23E%2BF");
  });

  it("starts the body with blank lines for the text, then the version and platform block", () => {
    const body = parse(feedbackMailto(info)).body;
    expect(body).toBe(feedbackBody(info));
    expect(body.startsWith("\n\n\n")).toBe(true);
    const block = body.trimStart().split("\n");
    expect(block).toEqual(["— Служебная информация —", "App: 1.0.0", "Platform: Android 14 (API 34)", "Language: ru"]);
  });

  it("writes an unknown version and platform version as «?»", () => {
    const body = feedbackBody({ ...info, version: null, platformVersion: undefined, platform: "ios" });
    expect(body).toContain("App: ?");
    expect(body).toContain("Platform: iOS ?");
  });

  it("labels the platform: Android release with its API level, iOS version", () => {
    expect(platformLabel("android", 34)).toBe("Android 14 (API 34)");
    expect(platformLabel("android", 32)).toBe("Android 12L (API 32)");
    expect(platformLabel("android", 40)).toBe("Android API 40");
    expect(platformLabel("android", undefined)).toBe("Android API ?");
    expect(platformLabel("ios", "17.4")).toBe("iOS 17.4");
    expect(platformLabel("web", undefined)).toBe("web");
  });
});
