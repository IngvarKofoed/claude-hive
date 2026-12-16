import { render } from "@testing-library/react";
import type { ProjectIcon } from "@hive/shared";
import { describe, expect, it } from "vitest";
import { ProjectMark } from "./ProjectMark";
import styles from "./ProjectMark.module.css";
import dotStyles from "./ProjectDot.module.css";

const printer: ProjectIcon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] };

describe("ProjectMark", () => {
  it("draws the icon in the project's color when there is one", () => {
    const { container } = render(<ProjectMark color="teal" icon={printer} />);
    const mark = container.firstElementChild!;
    expect(mark).toHaveAttribute("data-project-color", "teal");
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark.querySelector("svg rect")).not.toBeNull();
    expect(container.querySelector(`.${dotStyles.dot}`)).toBeNull();
  });

  it("draws the dot when there is no icon", () => {
    const { container } = render(<ProjectMark color="pink" icon={null} className="extra" />);
    const dot = container.firstElementChild!;
    expect(dot).toHaveClass(dotStyles.dot!, "extra");
    expect(dot).toHaveAttribute("data-project-color", "pink");
    expect(dot).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("puts the dot in a box as wide as the icon when boxed", () => {
    const { container } = render(<ProjectMark color="pink" icon={null} size="sm" boxed />);
    const box = container.firstElementChild!;
    expect(box).toHaveClass(styles.box!, styles.sm!);
    expect(box).toHaveAttribute("aria-hidden", "true");
    expect(box.firstElementChild).toHaveClass(dotStyles.dot!);
  });

  it("draws the icon alone when boxed and there is one", () => {
    const { container } = render(<ProjectMark color="pink" icon={printer} size="sm" boxed />);
    expect(container.firstElementChild).toHaveClass(styles.icon!, styles.sm!);
    expect(container.querySelector(`.${styles.box}`)).toBeNull();
  });

  it("maps each size to its class, md by default", () => {
    const size = (s?: "sm" | "md" | "lg") =>
      render(<ProjectMark color="blue" icon={printer} size={s} />).container.firstElementChild!;
    expect(size()).toHaveClass(styles.md!);
    expect(size("sm")).toHaveClass(styles.sm!);
    expect(size("lg")).toHaveClass(styles.lg!);
  });
});
