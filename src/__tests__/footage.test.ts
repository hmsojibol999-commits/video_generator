import assert from "node:assert/strict";
import test from "node:test";
import { mapPixabayVideos } from "../footage.js";

const sample = {
  hits: [
    {
      id: 101,
      pageURL: "https://pixabay.com/videos/example-landscape-101/",
      duration: 12,
      user: "VideoMaker",
      user_id: 42,
      videos: {
        medium: { url: "https://cdn.pixabay.com/video/landscape-medium.mp4", width: 1280, height: 720, thumbnail: "https://cdn.pixabay.com/video/thumb.jpg" },
        large: { url: "https://cdn.pixabay.com/video/landscape-large.mp4", width: 1920, height: 1080 },
      },
    },
    {
      id: 202,
      pageURL: "https://pixabay.com/videos/example-portrait-202/",
      duration: 8,
      user: "PortraitMaker",
      user_id: 84,
      videos: {
        medium: { url: "https://cdn.pixabay.com/video/portrait-medium.mp4", width: 720, height: 1280, thumbnail: "https://cdn.pixabay.com/video/portrait.jpg" },
      },
    },
    { id: 303, videos: {} },
  ],
};

test("Pixabay mapper prefers medium rendition and preserves attribution", () => {
  const hits = mapPixabayVideos(sample, 5, "landscape");
  assert.equal(hits.length, 2);
  assert.equal(hits[0].provider, "pixabay");
  assert.equal(hits[0].id, "101");
  assert.equal(hits[0].fileUrl, "https://cdn.pixabay.com/video/landscape-medium.mp4");
  assert.equal(hits[0].pageUrl, "https://pixabay.com/videos/example-landscape-101/");
  assert.equal(hits[0].author, "VideoMaker");
  assert.equal(hits[0].authorUrl, "https://pixabay.com/users/VideoMaker-42/");
});

test("Pixabay mapper ranks portrait footage first for vertical videos", () => {
  const hits = mapPixabayVideos(sample, 5, "portrait");
  assert.equal(hits[0].id, "202");
  assert.equal(hits[0].height > hits[0].width, true);
});

test("Pixabay mapper handles empty or malformed responses", () => {
  assert.deepEqual(mapPixabayVideos({}, 5, "landscape"), []);
  assert.deepEqual(mapPixabayVideos({ hits: [{ id: 1, videos: {} }] }, 5, "landscape"), []);
  assert.equal(mapPixabayVideos(sample, 1, "landscape").length, 1);
});
