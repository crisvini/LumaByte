import { type VersionHeaderFields } from "./versionHeader.js";
/** Encrypts a payload under the local key. On `CONTROL` and `CONTROL_NEW`,
 * the version header goes in front of the ciphertext in the clear, holding
 * `fields`, which default to zeros. An empty payload comes back empty. */
export declare function encryptV33Payload(command: number, plaintext: Uint8Array, localKey: Uint8Array, fields?: VersionHeaderFields): Buffer;
/** Decrypts a payload from a device. A payload that starts with "3.3" loses
 * its first 15 bytes first, whatever the 12 after "3.3" hold: a device may put
 * a CRC, a sequence number and a source ID there. An empty payload comes back
 * empty. It throws a `TuyaError` with code `DECRYPTION_FAILED` when the
 * padding is wrong, which a wrong key causes for all but about 1 in 256
 * payloads. */
export declare function decryptV33Payload(payload: Uint8Array, localKey: Uint8Array): Buffer;
//# sourceMappingURL=v33Payload.d.ts.map