import { describe, it, expect } from "vitest";
import { S3Provider } from "../src/storage/s3-provider.js";
import { takeBlockedS3 } from "./s3-guard.js";

describe("test environment storage", () => {
  it("defaults to the folder provider in a temporary directory", () => {
    expect(process.env.STORAGE_PROVIDER).toBe("folder");
    expect(process.env.STORAGE_FOLDER_PATH).toContain("vitest-storage-");
  });

  it("blocks a request to AWS S3 before it is sent", async () => {
    // A HEAD with made-up credentials: harmless even if the guard ever stopped working.
    const provider = new S3Provider({
      region: "us-east-1",
      bucket: "screenshots",
      accessKeyId: "guard-test",
      secretAccessKey: "guard-test", // pragma: allowlist secret
      forcePathStyle: true,
      signedUrlTtl: 60,
    });
    await expect(provider.exists("guard-test")).rejects.toThrow(/Blocked a test/);
    // Taken here, or the shared afterEach would fail this test.
    expect(takeBlockedS3()).toContain("s3.us-east-1.amazonaws.com");
  });
});
