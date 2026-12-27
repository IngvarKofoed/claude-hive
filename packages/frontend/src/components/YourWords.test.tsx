import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { YourWords } from "./YourWords";

const A = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
const B = "1c7e8d5f-2a3b-4c4d-9eaf-1b2c3d4e5f60";

describe("YourWords", () => {
  it("splits the markers out and puts the thumbnails before the words", () => {
    const { container } = render(<YourWords text={`Look at this\n\n[[image:${A}]]\n[[image:${B}]]`}>{(w) => <p>{w}</p>}</YourWords>);
    expect(screen.queryByText(/\[\[image/)).toBeNull();
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(2);
    expect(imgs[0]!.getAttribute("src")).toContain(A);
    expect(screen.getByRole("button", { name: "Open image 2 of 2" })).toBeInTheDocument();
    const words = screen.getByText("Look at this");
    expect(imgs[0]!.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("draws no words element for images alone", () => {
    const { container } = render(<YourWords text={`[[image:${A}]]`}>{(w) => <p>{w}</p>}</YourWords>);
    expect(container.querySelector("p")).toBeNull();
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });

  it("renders just the words without markers", () => {
    const { container } = render(<YourWords text="Plain">{(w) => <p>{w}</p>}</YourWords>);
    expect(container.innerHTML).toBe("<p>Plain</p>");
  });

  it("draws a chip per file, after the images, linking to the file", () => {
    const text = `See\n\n[[image:${A}]]\n[[file:${B}|2048|a%20b.zip]]\n[[file:${A}|1048576|notes.pdf]]\n[[file:${A}|10|run.log]]`;
    render(<YourWords text={text}>{(w) => <p>{w}</p>}</YourWords>);
    const zip = screen.getByRole("link", { name: /a b\.zip/ });
    expect(zip).toHaveAttribute("href", `/api/files/${B}`);
    expect(zip).toHaveAttribute("target", "_blank");
    expect(zip).toHaveAttribute("rel", "noopener");
    expect(zip).toHaveAttribute("download", "a b.zip");
    expect(zip).toHaveTextContent("2 KB");
    const pdf = screen.getByRole("link", { name: /notes\.pdf/ });
    expect(pdf).not.toHaveAttribute("download");
    expect(pdf).toHaveTextContent("1.0 MB");
    expect(screen.getByRole("link", { name: /run\.log/ })).not.toHaveAttribute("download");
    expect(screen.queryByText(/\[\[file/)).toBeNull();
  });

  it("draws files alone with no image row and no words", () => {
    const { container } = render(<YourWords text={`[[file:${B}|5|x.txt]]`}>{(w) => <p>{w}</p>}</YourWords>);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("p")).toBeNull();
    expect(screen.getByRole("link")).toBeInTheDocument();
  });
});
