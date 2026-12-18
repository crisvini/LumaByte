import type { DataPoints, ProtocolVersion } from "@open-tuya/core";
/** The versions a gateway reaches the devices behind it on: no source shows
 * a 3.1 or 3.2 gateway. */
export type GatewayProtocolVersion = Exclude<ProtocolVersion, "3.1" | "3.2">;
export interface DataPointRequest {
    command: number;
    plaintext: Buffer;
}
/** Builds the request that reads a device's data points. */
export declare function buildQuery(version: ProtocolVersion, deviceId: string): DataPointRequest;
/** Builds the request that writes `dataPoints`, stamped `timeInSeconds`. */
export declare function buildControl(version: ProtocolVersion, deviceId: string, dataPoints: DataPoints, timeInSeconds: number): DataPointRequest;
/** Builds the request that reads `dataPoints` of a 3.2 or 3.3 device by
 * writing null to each, stamped `timeInSeconds`: the write body, each value
 * null. */
export declare function buildNullRead(deviceId: string, dataPoints: readonly string[], timeInSeconds: number): DataPointRequest;
/** Builds the request that reads the data points of the device behind a
 * gateway with `nodeId`. */
export declare function buildSubDeviceQuery(nodeId: string): DataPointRequest;
/** Builds the request that writes `dataPoints` to the device behind a
 * gateway with `nodeId`, stamped `timeInSeconds`. */
export declare function buildSubDeviceControl(version: GatewayProtocolVersion, nodeId: string, dataPoints: DataPoints, timeInSeconds: number): DataPointRequest;
/** Reads the data points out of a decrypted payload, at `dps` or
 * `data.dps`, with the node ID of the device behind a gateway they are from,
 * at `cid` or `data.cid`. It returns `undefined` for a payload that is not
 * JSON or holds no data points. */
export declare function parseReport(payload: Uint8Array): {
    dataPoints: DataPoints;
    nodeId?: string;
} | undefined;
/** Reads the data points out of a decrypted payload, at `dps` or
 * `data.dps`. It returns `undefined` for a payload that is not JSON or holds
 * neither. */
export declare function parseDataPoints(payload: Uint8Array): DataPoints | undefined;
//# sourceMappingURL=dataPoints.d.ts.map