import { describe, expect, it } from "vitest";
import { isOwner } from "@/lib/owner";

describe("isOwner", () => {
  it("accepts the allowed ID as a number or a string", () => {
    expect(isOwner(12345, "12345")).toBe(true);
    expect(isOwner("12345", " 12345 ")).toBe(true);
  });

  it("rejects other IDs", () => {
    expect(isOwner(1234, "12345")).toBe(false);
    expect(isOwner("123456", "12345")).toBe(false);
  });

  it("fails closed when the allowlist is missing or not a number", () => {
    expect(isOwner(12345, undefined)).toBe(false);
    expect(isOwner("", "")).toBe(false);
    expect(isOwner("abc", "abc")).toBe(false);
  });

  it("rejects missing or odd session values", () => {
    expect(isOwner(undefined, "12345")).toBe(false);
    expect(isOwner(null, "12345")).toBe(false);
    expect(isOwner({ toString: () => "12345" }, "12345")).toBe(false);
  });
});
