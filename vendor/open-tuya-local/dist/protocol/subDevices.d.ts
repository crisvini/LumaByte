import type { DataPointRequest } from "./dataPoints.js";
/** What a gateway reports of the devices behind it, by node ID. */
export interface SubDeviceStatus {
    online: readonly string[];
    offline: readonly string[];
}
/** Builds the request that asks a gateway which devices behind it are
 * online. */
export declare function buildSubDeviceStatusQuery(): DataPointRequest;
/** Reads a gateway's report of the devices behind it out of a decrypted
 * payload. It returns `undefined` for any other payload, such as the empty
 * frame a 3.4 gateway sends before its report. */
export declare function parseSubDeviceStatus(payload: Uint8Array): SubDeviceStatus | undefined;
//# sourceMappingURL=subDevices.d.ts.map