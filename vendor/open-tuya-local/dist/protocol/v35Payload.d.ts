import { type VersionHeaderFields } from "./versionHeader.js";
/** On `CONTROL` and `CONTROL_NEW`, puts the version header in front of a
 * payload, holding `fields`, which default to zeros. `encodeV35Frame`
 * encrypts the result. */
export declare function encodeV35Payload(command: number, plaintext: Uint8Array, fields?: VersionHeaderFields): Buffer;
/** Drops the first 15 bytes of a payload from `decodeV35Frames` that starts
 * with "3.5". */
export declare function decodeV35Payload(payload: Uint8Array): Buffer;
//# sourceMappingURL=v35Payload.d.ts.map