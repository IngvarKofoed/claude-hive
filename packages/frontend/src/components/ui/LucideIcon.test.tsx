import { render } from "@testing-library/react";
import type { IconNode } from "@hive/shared";
import { describe, expect, it } from "vitest";
import { LucideIcon } from "./LucideIcon";

const PRINTER: IconNode = [
  ["path", { d: "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" }],
  ["path", { d: "M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" }],
  ["rect", { x: "6", y: "14", width: "12", height: "8", rx: "1" }],
];

describe("LucideIcon", () => {
  it("draws a decorative svg on Lucide's 24-unit grid", () => {
    const { container } = render(<LucideIcon node={PRINTER} />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("focusable", "false");
    expect(svg.children).toHaveLength(3);
    expect(svg.querySelectorAll("path")[1]).toHaveAttribute("d", "M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6");
    expect(svg.querySelector("rect")).toHaveAttribute("rx", "1");
  });

  it("draws every shape it knows, and keeps a shape's own fill", () => {
    const node: IconNode = [
      ["circle", { cx: "12", cy: "12", r: "1", fill: "currentColor" }],
      ["line", { x1: "0", y1: "0", x2: "24", y2: "24" }],
      ["polyline", { points: "1 2 3 4" }],
      ["ellipse", { cx: "12", cy: "5", rx: "9", ry: "3" }],
      ["polygon", { points: "1 2 3 4 5 6" }],
    ];
    const { container } = render(<LucideIcon node={node} />);
    const svg = container.querySelector("svg")!;
    expect([...svg.children].map((c) => c.tagName)).toEqual(["circle", "line", "polyline", "ellipse", "polygon"]);
    expect(svg.querySelector("circle")).toHaveAttribute("fill", "currentColor");
  });

  it("skips a shape it doesn't draw", () => {
    const node: IconNode = [
      ["script", { src: "x.js" }],
      ["foreignObject", { width: "24" }],
      ["image", { href: "x.png" }],
      ["path", { d: "M0 0" }],
    ];
    const { container } = render(<LucideIcon node={node} />);
    const svg = container.querySelector("svg")!;
    expect([...svg.children].map((c) => c.tagName)).toEqual(["path"]);
    expect(container.querySelector("script, foreignObject, image")).toBeNull();
  });

  it("never hands a stored prop to React", () => {
    const tampered = [
      [
        "path",
        { d: "M0 0", onClick: "alert(1)", style: "color: red", dangerouslySetInnerHTML: { __html: "<b>x</b>" }, key: "k" },
      ],
    ] as unknown as IconNode;
    const { container } = render(<LucideIcon node={tampered} />);
    const path = container.querySelector("path")!;
    expect(path.getAttribute("d")).toBe("M0 0");
    expect(path.getAttributeNames().sort()).toEqual(["d"]);
    expect(path.innerHTML).toBe("");
  });
});
