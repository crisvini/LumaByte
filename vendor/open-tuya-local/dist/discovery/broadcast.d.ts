import { type ProtocolVersion } from "@open-tuya/core";
export declare const BROADCAST_KEY: Buffer<ArrayBufferLike>;
/** A device as its broadcast describes it. `host`, `deviceId` and `version`
 * are what `createLocalTuyaClient` takes. */
export interface DiscoveredTuyaDevice {
    /** The IP address the device reports for itself. */
    host: string;
    /** The ID Tuya calls `gwId`. */
    deviceId: string;
    version: ProtocolVersion;
    productKey: string;
}
/** Reads a datagram a device sent: a broadcast, or a 3.5 device's answer to a
 * request. It returns `undefined` for any other datagram: one that is not a
 * whole frame, whose CRC or tag is wrong, that a client sent, or from a device
 * of a version this package does not speak. */
export declare function decodeBroadcast(datagram: Uint8Array): DiscoveredTuyaDevice | undefined;
//# sourceMappingURL=broadcast.d.ts.map