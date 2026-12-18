import { TuyaError } from "@open-tuya/core";
export interface TuyaFrame {
    sequenceNumber: number;
    command: number;
    payload: Uint8Array;
}
/** A frame from a device. It carries a return code ahead of its payload,
 * which a frame from a client does not. */
export interface ReceivedTuyaFrame extends TuyaFrame {
    returnCode: number;
}
export interface DecodedFrames {
    frames: ReceivedTuyaFrame[];
    /** One error for each whole frame left out of `frames`: its CRC, HMAC or
     * tag is wrong, or its payload does not decrypt. The frames after it are
     * read all the same. */
    errors: TuyaError[];
    /** The bytes of a frame not yet whole, to put in front of the next read. */
    remainder: Buffer;
    /** A `TuyaError` with code `MALFORMED_FRAME`, set for a length field out of
     * range. The whole frames before it are in `frames`, and the bytes from it
     * on are dropped, as the reader has lost its place in the stream. */
    malformed?: TuyaError;
}
/** Frames a payload for a 3.1 to 3.3 device, with a CRC32 and no return
 * code. */
export declare function encodeFrame(frame: TuyaFrame): Buffer;
/** Frames a payload for a 3.4 device, with an HMAC-SHA256 under `key` and no
 * return code. `key` is the local key during the session key negotiation,
 * and the session key after it. */
export declare function encodeV34Frame(frame: TuyaFrame, key: Uint8Array): Buffer;
/** Splits the bytes read from a 3.1 to 3.3 device into whole frames. A
 * payload and the remainder are views of `bytes`, not copies. A frame whose
 * CRC is wrong goes in `errors` as a `TuyaError` with code `MALFORMED_FRAME`.
 * A length field under 12 or over 102,400 sets `malformed`. It does not check
 * the suffix: see DESIGN.md#received-frames. */
export declare function decodeFrames(bytes: Uint8Array): DecodedFrames;
/** Splits the bytes read from a 3.4 device into whole frames, checking each
 * HMAC under `key`: the local key during the session key negotiation, and the
 * session key after it. A payload and the remainder are views of `bytes`,
 * not copies. A frame whose HMAC is wrong goes in `errors` as a `TuyaError`
 * with code `DECRYPTION_FAILED`. A length field under 40 or over 102,400 sets
 * `malformed`. */
export declare function decodeV34Frames(bytes: Uint8Array, key: Uint8Array): DecodedFrames;
//# sourceMappingURL=frame.d.ts.map