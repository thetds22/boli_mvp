import { describe, expect, it } from "vitest";
import { parseLiveComment } from "../services/comment-parser";

describe("parseLiveComment (Indian IG Live Comment Parser)", () => {
  describe("explicit item codes", () => {
    it.each([
      ["BOOK 101", "101"],
      ["book 101", "101"],
      ["BOOK101", "101"],
      ["book-101", "101"],
      ["Book #101!! 😍🔥", "101"],
      ["MINE 102", "102"],
      ["mine #102 please 🙏", "102"],
      ["#103", "103"],
      ["104", "104"],
      ["105 pls", "105"],
      ["106 book karo", "106"],
      ["107 chahiye", "107"],
      ["sold 108", "108"],
      ["i want 109", "109"],
      ["book A12", "A12"],
      ["#K05", "K05"],
    ])('parses "%s" as EXPLICIT_CODE "%s"', (comment, expectedCode) => {
      const result = parseLiveComment(comment, { activeItemCode: "999" });
      expect(result).toMatchObject({
        type: "CLAIM",
        code: expectedCode,
        matchSource: "EXPLICIT_CODE",
      });
    });

    it("prioritizes known session item codes including hyphenated codes", () => {
      const result = parseLiveComment("book SARI-04 please", {
        availableCodes: ["101", "SARI-04"],
      });
      expect(result).toMatchObject({
        type: "CLAIM",
        code: "SARI-04",
        matchSource: "EXPLICIT_CODE",
      });
    });
  });

  describe("active item fallback", () => {
    it.each([
      "MINE",
      "mine!! 😍",
      "book",
      "Book please",
      "book karo",
      "sold",
      "I want this",
      "chahiye",
      "mera",
      "lelo",
      "done",
      "ye wala book krdo",
    ])('maps "%s" to activeItemCode when toggled', (comment) => {
      const result = parseLiveComment(comment, { activeItemCode: "205" });
      expect(result).toMatchObject({
        type: "CLAIM",
        code: "205",
        matchSource: "ACTIVE_ITEM_FALLBACK",
      });
    });

    it("ignores implicit claim when no activeItemCode is set", () => {
      const result = parseLiveComment("MINE", { activeItemCode: null });
      expect(result).toMatchObject({
        type: "IGNORE",
        reason: "NO_ACTIVE_ITEM",
      });
    });
  });

  describe("price inquiries & chatter guardrails", () => {
    it.each([
      ["PP", null],
      ["pp please", null],
      ["price?", null],
      ["price 101?", "101"],
      ["101 kitne ka hai", "101"],
      ["how much for #102", "102"],
      ["kya rate hai", null],
    ])('classifies "%s" as PRICE_INQUIRY (never locks inventory)', (comment, code) => {
      const result = parseLiveComment(comment, { activeItemCode: "101" });
      expect(result).toMatchObject({
        type: "PRICE_INQUIRY",
        code,
      });
    });

    it.each([
      "so pretty 😍",
      "nice collection di",
      "COD available?",
      "shipping charges?",
      "size kya hai?",
      "₹500",
      "500rs",
      "   🔥🔥  ",
    ])('ignores non-buying chatter "%s"', (comment) => {
      const result = parseLiveComment(comment, { activeItemCode: "101" });
      expect(result.type).toBe("IGNORE");
    });
  });
});