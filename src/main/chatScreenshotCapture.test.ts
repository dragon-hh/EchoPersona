import { describe, expect, it } from "vitest";

import { calculateScreenshotPixelCrop } from "./chatScreenshotCapture";

describe("chat screenshot crop mapping", () => {
  it("maps a DIP selection to 125% display pixels", () => {
    expect(
      calculateScreenshotPixelCrop(
        { x: 100, y: 80, width: 400, height: 200 },
        { width: 1536, height: 864 },
        { width: 1920, height: 1080 }
      )
    ).toEqual({
      x: 125,
      y: 100,
      width: 500,
      height: 250
    });
  });

  it("clamps a 150% display selection at the image edge", () => {
    expect(
      calculateScreenshotPixelCrop(
        { x: 1270, y: 710, width: 20, height: 20 },
        { width: 1280, height: 720 },
        { width: 1920, height: 1080 }
      )
    ).toEqual({
      x: 1905,
      y: 1065,
      width: 15,
      height: 15
    });
  });

  it("uses independent horizontal and vertical scale ratios", () => {
    expect(
      calculateScreenshotPixelCrop(
        { x: 100, y: 50, width: 200, height: 100 },
        { width: 1000, height: 500 },
        { width: 1500, height: 1000 }
      )
    ).toEqual({
      x: 150,
      y: 100,
      width: 300,
      height: 200
    });
  });
});
