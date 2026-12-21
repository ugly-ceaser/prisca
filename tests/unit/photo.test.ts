import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { normalizePhoto } from "@/server/photo";

const image = (width = 900, height = 600) =>
  sharp({ create: { width, height, channels: 3, background: "#3377aa" } });

describe("normalizePhoto", () => {
  it.each(["jpeg", "png", "webp"] as const)("redraws a %s as a small WebP", async (format) => {
    const result = await normalizePhoto(await image().toFormat(format).toBuffer());
    expect(await sharp(result!).metadata()).toMatchObject({ format: "webp", width: 512, height: 512 });
  });
  it("drops the location and camera details", async () => {
    const file = await image()
      .withExif({ IFD0: { Make: "Phone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(file).metadata()).exif).toBeDefined();
    expect((await sharp((await normalizePhoto(file))!).metadata()).exif).toBeUndefined();
  });
  it("refuses SVG, GIF, HTML and empty files", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
    for (const file of [svg, await image(9, 9).gif().toBuffer(), Buffer.from("<html>"), Buffer.alloc(0)]) {
      expect(await normalizePhoto(file)).toBeNull();
    }
  });
  it("refuses a real signature with broken contents", async () => {
    const jpeg = await image().jpeg().toBuffer();
    expect(await normalizePhoto(jpeg.subarray(0, jpeg.length / 2))).toBeNull();
    expect(await normalizePhoto(Buffer.concat([jpeg.subarray(0, 3), Buffer.from("<script>")]))).toBeNull();
  });
  it("refuses animated WebP and PNG", async () => {
    const frames = Buffer.concat([Buffer.alloc(300, 10), Buffer.alloc(300, 200)]);
    const webp = await sharp(frames, { raw: { width: 10, height: 20, channels: 3, pageHeight: 10 } })
      .webp({ loop: 0, delay: [100, 100] })
      .toBuffer();
    expect((await sharp(webp).metadata()).pages).toBe(2);
    expect(await normalizePhoto(webp)).toBeNull();
    const png = await image(10, 10).png().toBuffer();
    const acTL = Buffer.alloc(20);
    acTL.writeUInt32BE(8, 0);
    acTL.write("acTL", 4, "latin1");
    expect(await normalizePhoto(Buffer.concat([png.subarray(0, 33), acTL, png.subarray(33)]))).toBeNull();
  });
  it("refuses an image with too many pixels", async () => {
    expect(await normalizePhoto(await image(8000, 7000).png().toBuffer())).toBeNull();
  });
});
