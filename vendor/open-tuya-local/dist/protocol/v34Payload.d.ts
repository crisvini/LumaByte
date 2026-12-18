import { type VersionHeaderFields } from "./versionHeader.js";
/** On `CONTROL` and `CONTROL_NEW`, puts the version header in front of a
 * payload, holding `fields`, which default to zeros. It then encrypts the
 * whole under `key`: the local key during the session key negotiation, and
 * the session key after it. An empty payload comes back empty. */
export declare function encryptV34Payload(command: number, plaintext: Uint8Array, key: Uint8Array, fields?: VersionHeaderFields): Buffer;
/** Decrypts a payload from a device under `key`, then drops the first 15
 * bytes of a plaintext that starts with "3.4". An empty payload comes back
 * empty. It throws a `TuyaError` with code `DECRYPTION_FAILED` when the
 * padding is wrong. */
export declare function decryptV34Payload(payload: Uint8Array, key: Uint8Array): Buffer;
//# sourceMappingURL=v34Payload.d.ts.map