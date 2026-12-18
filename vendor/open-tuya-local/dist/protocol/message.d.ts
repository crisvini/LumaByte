import type { ProtocolVersion } from "@open-tuya/core";
import { type DecodedFrames, type TuyaFrame } from "./frame.js";
import type { VersionHeaderFields } from "./versionHeader.js";
/** Encrypts and frames `message.payload`, a plaintext, for a device of
 * `version` under `key`. `iv` is used on 3.5 alone, and `fields` only on
 * `CONTROL` and `CONTROL_NEW` from 3.2 on, which carry the version header. */
export declare function encodeMessage(version: ProtocolVersion, message: TuyaFrame, key: Uint8Array, iv: Uint8Array, fields?: VersionHeaderFields): Buffer;
/** Splits the bytes read from a device of `version` into whole frames, and
 * decrypts each payload under `key` with its version header removed. A frame
 * that fails its check or does not decrypt goes in `errors`, and a length
 * field out of range sets `malformed`. */
export declare function decodeMessages(version: ProtocolVersion, bytes: Uint8Array, key: Uint8Array): DecodedFrames;
//# sourceMappingURL=message.d.ts.map