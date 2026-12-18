import { TuyaError } from "@open-tuya/core";
export interface FrameLayout {
    prefix: Buffer;
    lengthOffset: number;
    /** The bytes of a frame that its length field does not count. */
    uncountedLength: number;
    minLength: number;
}
export interface SplitFrames {
    frames: Buffer[];
    remainder: Buffer;
    /** Set for a length field out of range: the frames before it are in
     * `frames`, and the bytes from it on are dropped. */
    malformed?: TuyaError;
}
export declare function splitFrames(bytes: Uint8Array, layout: FrameLayout): SplitFrames;
//# sourceMappingURL=splitFrames.d.ts.map