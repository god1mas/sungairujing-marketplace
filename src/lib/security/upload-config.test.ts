// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@serwist/next", () => ({
  default: () => (config: unknown) => config,
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});
describe("bounded upload configuration", () => {
  it.each(["production", "development"] as const)(
    "keeps a bounded action body limit in %s",
    async (environment) => {
      vi.stubEnv("NODE_ENV", environment);
      vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
      const config = (await import("../../../next.config")).default;
      expect(config.experimental?.serverActions).toMatchObject({
        bodySizeLimit: "4mb",
      });
      expect(config.images?.dangerouslyAllowLocalIP).toBe(
        environment === "development",
      );
      expect(config.images?.remotePatterns).toHaveLength(1);
    },
  );
  it("does not enable private-IP optimization for a cloud Storage URL", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    expect(
      (await import("../../../next.config")).default.images
        ?.dangerouslyAllowLocalIP,
    ).toBe(false);
  });
});
