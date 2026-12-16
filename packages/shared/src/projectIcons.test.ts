import { describe, expect, it } from "vitest";
import { parseProjectIcon, plainAttributes, plainIconNode } from "./projectIcons";

const PRINTER = [
  ["path", { d: "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" }],
  ["rect", { x: "6", y: "14", width: "12", height: "8", rx: "1" }],
];

describe("plainIconNode", () => {
  it("keeps the shapes and their string or number attributes", () => {
    expect(plainIconNode(PRINTER)).toEqual(PRINTER);
    expect(plainIconNode([["circle", { cx: 12, cy: 12, r: 3, fill: "currentColor" }]])).toEqual([
      ["circle", { cx: 12, cy: 12, r: 3, fill: "currentColor" }],
    ]);
  });

  it("drops props React would act on, and values that aren't strings or numbers", () => {
    const node = plainIconNode([
      [
        "path",
        {
          d: "M0 0",
          key: "k",
          ref: "r",
          style: "color: red",
          children: "x",
          dangerouslySetInnerHTML: { __html: "<script>" },
          onClick: "alert(1)",
          onload: "alert(1)",
          ONMOUSEOVER: "alert(1)",
          nested: { a: 1 },
          fn: () => 1,
          flag: true,
          empty: null,
          inf: Infinity,
        },
      ],
    ]);
    expect(node).toEqual([["path", { d: "M0 0" }]]);
  });

  it("never sets an object's prototype from a stored name", () => {
    const attrs = plainAttributes(JSON.parse('{"__proto__": {"polluted": "yes"}, "d": "M0 0"}'));
    expect(attrs).toEqual({ d: "M0 0" });
    expect(Object.getPrototypeOf(attrs)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("keeps a shape it doesn't draw, for the drawing to skip", () => {
    expect(plainIconNode([["script", { src: "x" }]])).toEqual([["script", { src: "x" }]]);
  });

  it("refuses anything that isn't a list of [shape, attributes] pairs", () => {
    expect(plainIconNode(null)).toBeNull();
    expect(plainIconNode("path")).toBeNull();
    expect(plainIconNode({ path: {} })).toBeNull();
    expect(plainIconNode([["path"]])).toBeNull();
    expect(plainIconNode([[1, {}]])).toBeNull();
    expect(plainIconNode([["path", []]])).toBeNull();
    expect(plainIconNode([])).toEqual([]);
  });
});

describe("parseProjectIcon", () => {
  it("reads a stored icon", () => {
    expect(parseProjectIcon(JSON.stringify({ name: "printer", node: PRINTER }))).toEqual({
      name: "printer",
      node: PRINTER,
    });
  });

  it("reads null for no icon and for a bad row, so the dot shows", () => {
    expect(parseProjectIcon(null)).toBeNull();
    expect(parseProjectIcon("")).toBeNull();
    expect(parseProjectIcon("{not json")).toBeNull();
    expect(parseProjectIcon("[]")).toBeNull();
    expect(parseProjectIcon(JSON.stringify({ node: PRINTER }))).toBeNull();
    expect(parseProjectIcon(JSON.stringify({ name: "", node: PRINTER }))).toBeNull();
    expect(parseProjectIcon(JSON.stringify({ name: "printer", node: "M0 0" }))).toBeNull();
    expect(parseProjectIcon(JSON.stringify({ name: "printer" }))).toBeNull();
  });

  it("strips what plainIconNode strips", () => {
    const icon = parseProjectIcon(JSON.stringify({ name: "x", node: [["path", { d: "M0 0", onClick: "y" }]] }));
    expect(icon).toEqual({ name: "x", node: [["path", { d: "M0 0" }]] });
  });
});
