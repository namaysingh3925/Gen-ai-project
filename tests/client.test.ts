import { beforeEach, describe, expect, it, vi } from "vitest";
import { getStoredKey, setStoredKey } from "@/lib/client";

const NEW = "minread.apiKey";
const OLD = "reposcribe.apiKey";
let data: Map<string, string>;

beforeEach(() => {
  data = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
});

describe("the browser's saved API key", () => {
  it("survives the rename: a key saved under the old name moves to the new one", () => {
    data.set(OLD, "rsk_old");
    expect(getStoredKey()).toBe("rsk_old");
    expect([...data]).toEqual([[NEW, "rsk_old"]]);
  });

  it("never lets an old key replace a newer one", () => {
    data.set(OLD, "rsk_old");
    data.set(NEW, "rsk_new");
    expect(getStoredKey()).toBe("rsk_new");
    expect(data.has(OLD)).toBe(false);
  });

  it("stays gone after it is removed", () => {
    data.set(OLD, "rsk_old");
    getStoredKey();
    setStoredKey(null);
    expect(getStoredKey()).toBeNull();
  });

  it("is null when there is none, or when storage is blocked", () => {
    expect(getStoredKey()).toBeNull();
    vi.stubGlobal("localStorage", undefined);
    expect(getStoredKey()).toBeNull();
  });
});
