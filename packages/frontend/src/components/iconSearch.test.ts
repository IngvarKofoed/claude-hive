import { describe, expect, it } from "vitest";
import { searchIcons, type CatalogIcon } from "./iconSearch";

const icon = (name: string, tags: string[] = []): CatalogIcon => ({ name, node: [], tags });
const names = (icons: CatalogIcon[]) => icons.map((i) => i.name);

describe("searchIcons", () => {
  it("gives every icon A to Z for an empty query", () => {
    const icons = [icon("zap"), icon("arrow-up"), icon("cloud")];
    expect(names(searchIcons(icons, "  "))).toEqual(["arrow-up", "cloud", "zap"]);
  });

  it("ranks exact, starts-with, word-starts, contains, then tags, A to Z inside each", () => {
    const icons = [
      icon("tag-only", ["sun"]),
      icon("moonsun"),
      icon("a-sun-b"),
      icon("sunrise"),
      icon("sun-dim"),
      icon("sun"),
      icon("b-sun"),
    ];
    expect(names(searchIcons(icons, "sun"))).toEqual(["sun", "sun-dim", "sunrise", "a-sun-b", "b-sun", "moonsun", "tag-only"]);
  });

  it("finds an icon by its tags after the ones named for the word", () => {
    const icons = [icon("cloud-sun", ["weather"]), icon("weather-station"), icon("zzz")];
    expect(names(searchIcons(icons, "weather"))).toEqual(["weather-station", "cloud-sun"]);
  });

  it("needs every word, in the name or a tag", () => {
    const icons = [icon("cloud-sun", ["weather"]), icon("cloud-rain"), icon("sun")];
    expect(names(searchIcons(icons, "cloud sun"))).toEqual(["cloud-sun"]);
    expect(names(searchIcons(icons, "cloud weather"))).toEqual(["cloud-sun"]);
  });

  it("reads hyphens as spaces and ignores case", () => {
    const icons = [icon("cloud-sun"), icon("cloud")];
    expect(names(searchIcons(icons, "Cloud Sun"))).toEqual(["cloud-sun"]);
    expect(names(searchIcons(icons, "cloud-sun"))).toEqual(["cloud-sun"]);
  });
});
