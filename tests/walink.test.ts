import test from "node:test";
import assert from "node:assert/strict";
import {
  LINK_CODE_LENGTH,
  makeLinkCode,
  maskNumber,
  parseLinkCode,
  waDigits,
  waMeUrl,
} from "../lib/wa-code.ts";

test("makeLinkCode makes a 6 character code from the safe alphabet", () => {
  for (let i = 0; i < 50; i++) {
    const code = makeLinkCode();
    assert.equal(code.length, LINK_CODE_LENGTH);
    assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/);
  }
});

test("parseLinkCode reads the link message in common shapes", () => {
  assert.equal(parseLinkCode("Link K7M2QX"), "K7M2QX");
  assert.equal(parseLinkCode("  link: k7m2qx  "), "K7M2QX");
  assert.equal(parseLinkCode("LINK-k7m2qx"), "K7M2QX");
});

test("parseLinkCode ignores normal messages and bad codes", () => {
  assert.equal(parseLinkCode("Pay electricity bill tomorrow"), null);
  assert.equal(parseLinkCode("Link"), null);
  assert.equal(parseLinkCode("K7M2QX"), null);
  assert.equal(parseLinkCode("Link K7M2Q"), null);
  assert.equal(parseLinkCode("Link K7M2QXY"), null);
  assert.equal(parseLinkCode("Link IO0L11"), null);
  assert.equal(parseLinkCode(undefined), null);
});

test("waDigits keeps only digits and rejects short values", () => {
  assert.equal(waDigits("whatsapp:+14155238886"), "14155238886");
  assert.equal(waDigits("+91 98765 43210"), "919876543210");
  assert.equal(waDigits(""), null);
  assert.equal(waDigits(undefined), null);
});

test("waMeUrl encodes the prefilled text", () => {
  assert.equal(waMeUrl("14155238886", "Link K7M2QX"), "https://wa.me/14155238886?text=Link%20K7M2QX");
});

test("maskNumber hides the middle digits", () => {
  assert.equal(maskNumber("919876543210"), "+91 •••••• 3210");
  assert.equal(maskNumber("12345"), "+12345");
});
