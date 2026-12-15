import { describe, expect, it } from "vitest";
import { AVATAR_ORIGIN, avatarSrc, initial } from "@/lib/account";

describe("initial", () => {
  it.each([
    ["made-up-owner", "M"],
    ["x", "X"],
    ["  spaced", "S"],
    ["7zip-fan", "7"],
    ["élan", "É"],
    ["😀smile", "😀"], // a whole character, never half of a surrogate pair
  ])("is the first letter of %j, upper-cased", (login, letter) => {
    expect(initial(login)).toBe(letter);
  });

  it.each([null, undefined, "", "   "])("is null without a login (%j)", (login) => {
    expect(initial(login)).toBeNull();
  });
});

describe("avatarSrc", () => {
  it("keeps GitHub's avatar link and asks for a small picture", () => {
    expect(avatarSrc(`${AVATAR_ORIGIN}/u/1001?v=4`)).toBe(`${AVATAR_ORIGIN}/u/1001?v=4&s=64`);
    expect(avatarSrc(`${AVATAR_ORIGIN}/u/1001?v=4&s=460`)).toBe(`${AVATAR_ORIGIN}/u/1001?v=4&s=64`);
    expect(avatarSrc("https://avatars.githubusercontent.com:443/u/1001")).toBe(`${AVATAR_ORIGIN}/u/1001?s=64`);
  });

  it.each([
    ["plain http", "http://avatars.githubusercontent.com/u/1001"],
    ["another host", "https://example.com/u/1001.png"],
    ["a host that only starts like GitHub's", "https://avatars.githubusercontent.com.example.com/u/1001"],
    ["a subdomain", "https://x.avatars.githubusercontent.com/u/1001"],
    ["another port", "https://avatars.githubusercontent.com:8443/u/1001"],
    ["a user name in the link", "https://someone@avatars.githubusercontent.com/u/1001"],
    ["script", "javascript:alert(1)"],
    ["inline data", "data:image/png;base64,AAAA"],
    ["a relative path", "/u/1001"],
    ["not a link", "not a link"],
    ["an empty string", ""],
  ])("refuses %s", (_, image) => {
    expect(avatarSrc(image)).toBeNull();
  });

  it.each([null, undefined, 42, {}, ["https://avatars.githubusercontent.com/u/1"]])("refuses a non-string (%j)", (image) => {
    expect(avatarSrc(image)).toBeNull();
  });
});
