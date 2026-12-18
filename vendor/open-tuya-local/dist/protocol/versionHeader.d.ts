import type { ProtocolVersion } from "@open-tuya/core";
/** The two numbers a sender puts in the version header: a serial number it
 * raises with each frame that carries the header, and an ID of its own. */
export interface VersionHeaderFields {
    serialNumber: number;
    sourceId: number;
}
/** Puts the version header in front of `payload` when `command` is `CONTROL`
 * or `CONTROL_NEW`: the version, a zero CRC, then `fields`. `fields` defaults
 * to zeros. */
export declare function addVersionHeader(version: ProtocolVersion, command: number, payload: Uint8Array, fields?: VersionHeaderFields): Buffer;
/** Drops the first 15 bytes of a payload that starts with the version,
 * whatever the 12 after the version hold: a device may put a CRC, a sequence
 * number and a source ID there. */
export declare function removeVersionHeader(version: ProtocolVersion, payload: Uint8Array): Buffer;
//# sourceMappingURL=versionHeader.d.ts.map