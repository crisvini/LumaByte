import type { DecodedFrames, TuyaFrame } from "./frame.js";
/** Frames and encrypts a payload for a 3.5 device under `key`: the local key
 * during the session key negotiation, and the session key after it. `iv` is
 * the 12 bytes GCM takes, which must differ for every frame under one key. */
export declare function encodeV35Frame(frame: TuyaFrame, key: Uint8Array, iv: Uint8Array): Buffer;
/** Splits the bytes read from a 3.5 device into whole frames and decrypts
 * each under `key`: the local key during the session key negotiation, and
 * the session key after it. The remainder is a view of `bytes`, not a copy. A
 * frame whose tag is wrong goes in `errors` as a `TuyaError` with code
 * `DECRYPTION_FAILED`. A length field under 32 or over 102,400 sets
 * `malformed`. */
export declare function decodeV35Frames(bytes: Uint8Array, key: Uint8Array): DecodedFrames;
//# sourceMappingURL=v35Frame.d.ts.map