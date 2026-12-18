/** Reads the device's nonce from its reply to `SESS_KEY_NEG_START`, the
 * decrypted payload of a `SESS_KEY_NEG_RESP` frame. It throws a `TuyaError`
 * with code `SESSION_KEY_NEGOTIATION_FAILED` when the payload is under 48
 * bytes, or its HMAC of `localNonce` is not one under `localKey`. */
export declare function parseSessionKeyResponse(payload: Uint8Array, localNonce: Uint8Array, localKey: Uint8Array): Buffer;
/** Builds the payload of `SESS_KEY_NEG_FINISH`. */
export declare function buildSessionKeyFinish(remoteNonce: Uint8Array, localKey: Uint8Array): Buffer;
export declare function deriveV34SessionKey(localNonce: Uint8Array, remoteNonce: Uint8Array, localKey: Uint8Array): Buffer;
export declare function deriveV35SessionKey(localNonce: Uint8Array, remoteNonce: Uint8Array, localKey: Uint8Array): Buffer;
//# sourceMappingURL=sessionKey.d.ts.map