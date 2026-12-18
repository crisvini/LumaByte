import { decryptAesEcb, encryptAesEcb } from "./aesEcb.js";
import { addVersionHeader, removeVersionHeader, } from "./versionHeader.js";
// Source: AES-128-ECB, the ciphertext sent raw rather than in base64, and the
// header in front of it in the clear are from
// https://github.com/codetheweb/tuyapi/commit/ab5c85e568d992f13107dbf684e6bec6df9bb7db.
// Source: An empty payload, as a heartbeat's, goes as no bytes, in
// https://github.com/AMoo-Miki/homebridge-tuya-lan/commit/45ad4893c18bbf308bd44ab286918d49833f2ed6:
// see DESIGN.md#protocol-33.
/** Encrypts a payload under the local key. On `CONTROL` and `CONTROL_NEW`,
 * the version header goes in front of the ciphertext in the clear, holding
 * `fields`, which default to zeros. An empty payload comes back empty. */
export function encryptV33Payload(command, plaintext, localKey, fields) {
    if (plaintext.length === 0) {
        return Buffer.alloc(0);
    }
    return addVersionHeader("3.3", command, encryptAesEcb(plaintext, localKey), fields);
}
// Source: A device sends an empty payload as an acknowledgement in
// https://github.com/jasonacox/tinytuya/commit/8528e03565d6dbaeebad372903de0adcfd3d037c.
/** Decrypts a payload from a device. A payload that starts with "3.3" loses
 * its first 15 bytes first, whatever the 12 after "3.3" hold: a device may put
 * a CRC, a sequence number and a source ID there. An empty payload comes back
 * empty. It throws a `TuyaError` with code `DECRYPTION_FAILED` when the
 * padding is wrong, which a wrong key causes for all but about 1 in 256
 * payloads. */
export function decryptV33Payload(payload, localKey) {
    if (payload.length === 0) {
        return Buffer.alloc(0);
    }
    return decryptAesEcb(removeVersionHeader("3.3", payload), localKey);
}
//# sourceMappingURL=v33Payload.js.map