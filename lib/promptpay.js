// ─────────────────────────────────────────────────────────────────────────────
// PromptPay QR Payload Generator
// Follows the EMVCo QR Code Specification used by Thai banking apps.
// ─────────────────────────────────────────────────────────────────────────────

/** Thai mobile proxy, padded to 13 digits for PromptPay tag 29.01. */
export function formatPhone(phone) {
  const local = phone.replace(/\D/g, "").replace(/^(?:0066|66|0)/, "");
  if (!/^[689]\d{8}$/.test(local)) throw new Error("เบอร์พร้อมเพย์ไม่ถูกต้อง");
  return "0066" + local;
}

// ─────────────────────────────────────────────────────────────────────────────
// EMVCo TLV helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build one EMVCo TLV field: ID (2 chars) + length (2 chars, zero-padded) + value.
 */
function f(id, value) {
  const len = String(value.length).padStart(2, "0");
  return `${id}${len}${value}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// CRC-16/CCITT-FALSE
// Poly: 0x1021 | Init: 0xFFFF | RefIn: false | RefOut: false | XorOut: 0x0000
// ─────────────────────────────────────────────────────────────────────────────

function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    }
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

// ─────────────────────────────────────────────────────────────────────────────
// Main export
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generate a PromptPay EMVCo QR payload string.
 *
 * @param {string} phoneNumber  Thai mobile number in any common format
 * @param {number} amount       Amount in THB (e.g. 250 or 250.50)
 * @returns {string}            Raw payload string — pass directly to a QR library
 */
export function generatePromptPayPayload(phoneNumber, amount) {
  const phone = formatPhone(phoneNumber);

  // Field 29 — Merchant Account Information (PromptPay)
  const merchantAccount = f("00", "A000000677010111") + f("01", phone);

  // Build payload body (everything before the CRC field)
  const body =
    f("00", "01") +                                        // Payload format indicator
    f("01", "12") +                                        // Point of initiation (dynamic)
    f("29", merchantAccount) +                             // PromptPay merchant account
    f("58", "TH") +
    f("53", "764") +
    f("54", amount.toFixed(2)) +
    "6304";

  // Append 4-character CRC checksum
  return body + crc16(body);
}
