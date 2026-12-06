import assert from "node:assert/strict";
import test from "node:test";

import {
  acceptsOnlyImages,
  cloudPickConfigFromEnv,
  driveMimeTypes,
  dropboxExtensions,
  dropboxReady,
  fileMatchesAccept,
  googleDriveReady,
  googleProjectNumber,
} from "@/lib/uploads/cloud-pick";

test("the Add a picture menu only steps in for picture uploads", () => {
  assert.equal(acceptsOnlyImages("image/jpeg,image/png,image/webp"), true);
  assert.equal(acceptsOnlyImages("image/*"), true);
  assert.equal(acceptsOnlyImages(".png, .jpg"), true);
  assert.equal(acceptsOnlyImages(""), false);
  assert.equal(acceptsOnlyImages(null), false);
  assert.equal(acceptsOnlyImages(".pdf,.docx,.png"), false);
  assert.equal(acceptsOnlyImages("video/mp4,.mp4"), false);
  assert.equal(acceptsOnlyImages(".csv,.xlsx"), false);
});

test("a picture from Drive or Dropbox must match what the field takes", () => {
  const accept = "image/jpeg,image/png,image/webp";
  assert.equal(fileMatchesAccept({ name: "a.jpg", type: "image/jpeg" }, accept), true);
  assert.equal(fileMatchesAccept({ name: "a.JPG", type: "" }, accept), true);
  assert.equal(fileMatchesAccept({ name: "a.heic", type: "image/heic" }, accept), false);
  assert.equal(fileMatchesAccept({ name: "a.gif", type: "image/gif" }, "image/*"), true);
  assert.equal(fileMatchesAccept({ name: "a.jpg", type: "image/jpeg" }, "image/png,image/jpg"), true);
});

test("Drive and Dropbox only list the kinds of picture the field takes", () => {
  assert.equal(driveMimeTypes("image/*"), null);
  assert.equal(driveMimeTypes("image/png,image/jpg"), "image/png,image/jpeg");
  assert.deepEqual(dropboxExtensions("image/*"), ["images"]);
  assert.deepEqual(dropboxExtensions("image/png,image/jpeg"), [".png", ".jpg", ".jpeg"]);
});

test("each option shows only once its key is set", () => {
  const none = cloudPickConfigFromEnv({});
  assert.equal(googleDriveReady(none), false);
  assert.equal(dropboxReady(none), false);

  const all = cloudPickConfigFromEnv({
    GOOGLE_CLIENT_ID: "123456789-abc.apps.googleusercontent.com",
    GOOGLE_PICKER_API_KEY: "key",
    DROPBOX_APP_KEY: " app ",
  });
  assert.equal(googleDriveReady(all), true);
  assert.equal(dropboxReady(all), true);
  assert.equal(all.dropboxAppKey, "app");
  assert.equal(googleProjectNumber("123456789-abc.apps.googleusercontent.com"), "123456789");
  assert.equal(googleDriveReady({ ...all, googlePickerApiKey: null }), false);
});
