import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, errorDetail, getActions, updateAction } from "./api";
import { mockControl } from "./mocks";

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("errorDetail understands FastAPI string and validation-list bodies and plain text", () => {
    expect(errorDetail({ detail: "meeting not found" }, "x")).toBe("meeting not found");
    expect(errorDetail({ detail: [{ loc: ["body", "title"], msg: "String should have at least 1 character" }] }, "x")).toBe(
      "title: String should have at least 1 character",
    );
    expect(errorDetail("<html>Bad gateway</html>", "x")).toBe("<html>Bad gateway</html>");
    expect(errorDetail(null, "fallback")).toBe("fallback");
  });

  it("mock filters mirror the contract (status, owner, q) and sort by updated_at desc", async () => {
    const all = await getActions();
    expect(all.items).toHaveLength(60);
    expect(all.owners).toHaveLength(6);
    const sorted = [...all.items].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    expect(all.items.map((a) => a.id)).toEqual(sorted.map((a) => a.id));
    const blocked = await getActions({ status: "blocked" });
    expect(blocked.items.every((a) => a.status === "blocked")).toBe(true);
    const q = await getActions({ q: "ROLLBACK" });
    expect(q.items.map((a) => a.title)).toEqual(["Draft the rollback runbook"]);
  });

  it("PATCH done sets completed_at, any other status clears it; unknown id → 404 ApiError", async () => {
    const done = await updateAction(101, { status: "done" });
    expect(done.item.completed_at).not.toBeNull();
    const reopened = await updateAction(101, { status: "open" });
    expect(reopened.item.completed_at).toBeNull();
    await expect(updateAction(9999, { status: "open" })).rejects.toMatchObject({ status: 404 });
  });

  it("failing endpoints raise ApiError with the HTTP status", async () => {
    mockControl.fail = ["/api/actions"];
    const err = await getActions().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
  });
});
