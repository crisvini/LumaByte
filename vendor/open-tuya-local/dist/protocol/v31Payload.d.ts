/** Seals a payload for a 3.1 device under the local key, on `CONTROL`
 * alone: every other command goes as it is. */
export declare function encryptV31Payload(command: number, plaintext: Uint8Array, localKey: Uint8Array): Buffer;
/** Opens a payload from a 3.1 device. A payload that starts with "3.1" is
 * sealed: it throws a `TuyaError` with code `DECRYPTION_FAILED` when its
 * signature is wrong or it does not decrypt, as a wrong local key causes.
 * Any other payload is plain text, and comes back as it is. */
export declare function decryptV31Payload(payload: Uint8Array, localKey: Uint8Array): Buffer;
//# sourceMappingURL=v31Payload.d.ts.map