import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";

describe("parseCsv", () => {
  it("splits rows and fields", () => {
    expect(parseCsv("a,b,c\n1,2,3\n")).toEqual({ rows: [["a", "b", "c"], ["1", "2", "3"]], more: false });
  });

  it("keeps commas, newlines and doubled quotes inside quoted fields", () => {
    const text = 'name,note\r\n"Doe, Jane","line one\nline two"\r\n"say ""hi""",x';
    expect(parseCsv(text).rows).toEqual([
      ["name", "note"],
      ["Doe, Jane", "line one\nline two"],
      ['say "hi"', "x"],
    ]);
  });

  it("keeps empty fields and a last row without a newline", () => {
    expect(parseCsv(",a,\n,,").rows).toEqual([["", "a", ""], ["", "", ""]]);
  });

  it("drops a byte-order mark and handles bare CR line ends", () => {
    expect(parseCsv("﻿a,b\rc,d").rows).toEqual([["a", "b"], ["c", "d"]]);
  });

  it("splits tab-separated text", () => {
    expect(parseCsv("a\tb,c\n1\t2", "\t").rows).toEqual([["a", "b,c"], ["1", "2"]]);
  });

  it("stops at the row limit and says more were left out", () => {
    expect(parseCsv("1\n2\n3\n", ",", 2)).toEqual({ rows: [["1"], ["2"]], more: true });
    expect(parseCsv("1\n2\n3", ",", 2)).toEqual({ rows: [["1"], ["2"]], more: true });
    expect(parseCsv("1\n2\n", ",", 2)).toEqual({ rows: [["1"], ["2"]], more: false });
  });

  it("reads an empty file as no rows", () => {
    expect(parseCsv("")).toEqual({ rows: [], more: false });
  });
});
