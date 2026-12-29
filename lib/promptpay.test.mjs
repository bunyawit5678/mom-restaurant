// run: node --test lib/promptpay.test.mjs
import test from "node:test";
import assert from "node:assert";
import { formatPhone, generatePromptPayPayload } from "./promptpay.js";

test("phone becomes the 13-digit PromptPay form", () => {
  for (const p of ["0812345678", "081-234-5678", "+66812345678", "0066812345678"]) {
    assert.equal(formatPhone(p), "0066812345678");
  }
});

test("payload matches the promptpay-qr reference library", () => {
  assert.equal(
    generatePromptPayPayload("0812345678", 100),
    "00020101021229370016A000000677010111011300668123456785802TH53037645406100.006304BB8A"
  );
});
