import { type VersionHeaderFields } from "./versionHeader.js";
/** Seals a payload for a 3.2 device under the local key, on `CONTROL` and
 * `CONTROL_NEW` alone, with the version header in front holding `fields`,
 * which default to zeros: every other command goes as it is. */
export declare function encryptV32Payload(command: number, plaintext: Uint8Array, localKey: Uint8Array, fields?: VersionHeaderFields): Buffer;
/** Opens a payload from a 3.2 device. A payload that starts with "3.2" loses
 * its version header and is decrypted: it throws a `TuyaError` with code
 * `DECRYPTION_FAILED` when it does not decrypt. Any other payload is plain
 * text, and comes back as it is. */
export declare function decryptV32Payload(payload: Uint8Array, localKey: Uint8Array): Buffer;
//# sourceMappingURL=v32Payload.d.ts.map